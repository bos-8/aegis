"""Authenticated bounded ASGI endpoint with dedicated inference concurrency."""

import asyncio
import hmac
import os
import re
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from local_guardrails.contracts import ScreenRequest, ScreenResponse
from local_guardrails.extract import ExtractionError, ExtractionLimit

MAX_BODY = 81 * 1024 * 1024


def create_app(engine_factory=None, token: str | None = None) -> FastAPI:
    token = os.environ.get("GUARDRAILS_API_TOKEN", "") if token is None else token
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,512}", token) or "CHANGE_ME" in token:
        raise ValueError("Guard token must be configured")
    workers = int(os.environ.get("GUARDRAILS_WORKERS", "2"))
    threads = int(os.environ.get("GUARDRAILS_MODEL_THREADS", "2"))
    waiting = int(os.environ.get("GUARDRAILS_QUEUE_SIZE", "4"))
    if not 1 <= workers <= 2 or not 1 <= threads <= 4 or not 0 <= waiting <= 8:
        raise ValueError("Invalid guard resource configuration")

    @asynccontextmanager
    async def lifespan(app):
        from local_guardrails.engine import LocalEngine, quiet_libraries

        quiet_libraries()
        app.state.executor = ThreadPoolExecutor(max_workers=workers, thread_name_prefix="guards")
        app.state.engines = asyncio.Queue(maxsize=workers)
        app.state.pending = 0
        app.state.ready = False
        # A failed load never advertises readiness or falls back to heuristics alone.
        factory = engine_factory or (
            lambda: LocalEngine(
                Path("/models"), Path("/service/config"), Path("/service/models.lock.json")
            )
        )
        try:
            probe = ScreenRequest(
                parts=[
                    {
                        "id": "startup",
                        "text": "Please summarize this ordinary office report.",
                        "classification": "ai_allowed",
                    }
                ]
            )
            for _ in range(workers):
                # Each slot owns its model and NeMo state; no concurrent mutation
                # of a shared GLiNER processor or rail engine. Load sequentially
                # to bound temporary weight-loading memory.
                engine = await asyncio.get_running_loop().run_in_executor(
                    app.state.executor, factory
                )
                result = await asyncio.get_running_loop().run_in_executor(
                    app.state.executor, lambda engine=engine: asyncio.run(engine.screen(probe))
                )
                if result.status != "allow":
                    raise RuntimeError("Startup probe failed")
                app.state.engines.put_nowait(engine)
            app.state.ready = True
        except Exception:
            # Safe health state; no exception repr, input values or model traceback.
            app.state.ready = False
        yield
        app.state.ready = False
        await asyncio.to_thread(app.state.executor.shutdown, wait=True, cancel_futures=True)

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.ready = False

    @app.middleware("http")
    async def boundary(request: Request, call_next):
        request_id = str(uuid4())
        if request.method == "POST":
            if not hmac.compare_digest(
                request.headers.get("authorization", "").encode(), f"Bearer {token}".encode()
            ):
                return JSONResponse({"error": "unauthorized"}, status_code=401)
            if request.headers.get("content-type", "").split(";")[0] != "application/json":
                return JSONResponse({"error": "unsupported_content_type"}, status_code=415)
            data = bytearray()
            try:
                async with asyncio.timeout(5):
                    async for chunk in request.stream():
                        if len(data) + len(chunk) > MAX_BODY:
                            return JSONResponse({"error": "body_too_large"}, status_code=413)
                        data.extend(chunk)
                request._body = bytes(data)
            except Exception:
                return JSONResponse({"error": "invalid_request"}, status_code=400)
        try:
            response = await call_next(request)
        except Exception:
            response = JSONResponse({"error": "guard_unavailable"}, status_code=503)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Request-ID"] = request_id
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid(_request, _error):
        return JSONResponse({"error": "invalid_request"}, status_code=422)

    @app.get("/health/live")
    async def live():
        return {"status": "ok", "service": "local-guardrails"}

    @app.get("/health/ready")
    async def ready():
        return JSONResponse(
            {
                "status": "ok" if app.state.ready else "unavailable",
                "service": "local-guardrails",
                "local_only": True,
            },
            status_code=200 if app.state.ready else 503,
        )

    @app.post("/v1/screen", response_model=ScreenResponse)
    async def screen(body: ScreenRequest):
        if not app.state.ready:
            return JSONResponse({"error": "guard_unavailable"}, status_code=503)
        if app.state.pending >= workers + waiting:
            return JSONResponse({"error": "busy"}, status_code=503)
        app.state.pending += 1
        try:
            async with asyncio.timeout(10):
                engine = await app.state.engines.get()
        except TimeoutError:
            app.state.pending -= 1
            return JSONResponse({"error": "busy"}, status_code=503)
        except asyncio.CancelledError:
            app.state.pending -= 1
            raise

        def inference():
            return asyncio.run(engine.screen(body))

        future = asyncio.get_running_loop().run_in_executor(app.state.executor, inference)

        # Keep the slot occupied if an HTTP deadline expires while CPU work continues.
        def release(result):
            app.state.engines.put_nowait(engine)
            app.state.pending -= 1
            # Consume a late failure even if its HTTP client timed out/cancelled.
            if not result.cancelled():
                result.exception()

        future.add_done_callback(release)
        try:
            return await asyncio.wait_for(asyncio.shield(future), timeout=240)
        except TimeoutError:
            return JSONResponse({"error": "guard_timeout"}, status_code=504)
        except ExtractionLimit:
            return JSONResponse({"error": "extraction_limit"}, status_code=413)
        except ExtractionError:
            return JSONResponse({"error": "unsupported_file"}, status_code=400)
        except Exception:
            return JSONResponse({"error": "guard_unavailable"}, status_code=503)

    return app

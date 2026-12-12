import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor

from fastapi.testclient import TestClient

from local_guardrails.contracts import SafePart, ScreenResponse
from local_guardrails.main import create_app

TOKEN = "synthetic-test-" + "a" * 40
HEADERS = {"Authorization": f"Bearer {TOKEN}"}
BODY = {"parts": [{"id": "one", "text": "A report", "classification": "ai_allowed"}]}


class EchoEngine:
    async def screen(self, request):
        return ScreenResponse(
            status="allow",
            reason="checked",
            parts=[SafePart(id=part.id, text=part.text) for part in request.parts],
        )


class BrokenEngine:
    async def screen(self, _request):
        raise ValueError("private payload must never appear in HTTP errors")


class ApiTests(unittest.TestCase):
    def test_authentication_validation_and_body_budget_precede_inference(self):
        with TestClient(create_app(EchoEngine, TOKEN)) as client:
            self.assertEqual(client.get("/health/ready").status_code, 200)
            self.assertEqual(client.post("/v1/screen", json=BODY).status_code, 401)
            self.assertEqual(
                client.post(
                    "/v1/screen", json=BODY, headers={"Authorization": "Bearer wrong"}
                ).status_code,
                401,
            )
            self.assertEqual(
                client.post("/v1/screen", content="text", headers=HEADERS).status_code, 415
            )
            response = client.post(
                "/v1/screen", json={"parts": [], "secret": TOKEN}, headers=HEADERS
            )
            self.assertEqual(response.status_code, 422)
            self.assertNotIn(TOKEN, response.text)
            self.assertEqual(
                client.post(
                    "/v1/screen",
                    content=b"x" * (81 * 1024 * 1024 + 1),
                    headers={**HEADERS, "Content-Type": "application/json"},
                ).status_code,
                413,
            )
            response = client.post("/v1/screen", json=BODY, headers=HEADERS)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers["cache-control"], "no-store")

    def test_load_or_inference_failure_never_advertises_ready_or_echoes_values(self):
        with TestClient(create_app(BrokenEngine, TOKEN)) as client:
            self.assertEqual(client.get("/health/ready").status_code, 503)
            response = client.post("/v1/screen", json=BODY, headers=HEADERS)
            self.assertEqual(response.status_code, 503)
            self.assertNotIn("private", response.text)
        with TestClient(create_app(EchoEngine, TOKEN)) as client:
            while not client.app.state.engines.empty():
                client.app.state.engines.get_nowait()
            for _ in range(2):
                client.app.state.engines.put_nowait(BrokenEngine())
            response = client.post("/v1/screen", json=BODY, headers=HEADERS)
            self.assertEqual(response.status_code, 503)
            self.assertNotIn("private", response.text)

    def test_server_is_not_ready_outside_lifespan(self):
        client = TestClient(create_app(EchoEngine, TOKEN))
        self.assertEqual(client.get("/health/ready").status_code, 503)

    def test_two_independent_slots_bounded_queue_and_responsive_health(self):
        release = threading.Event()
        lock = threading.Lock()
        active = 0
        maximum = 0
        instances = []

        class SlowEngine(EchoEngine):
            async def screen(self, request):
                nonlocal active, maximum
                if request.parts[0].id != "startup":
                    with lock:
                        active += 1
                        maximum = max(maximum, active)
                    release.wait(5)
                    with lock:
                        active -= 1
                return await super().screen(request)

        def factory():
            engine = SlowEngine()
            instances.append(engine)
            return engine

        with TestClient(create_app(factory, TOKEN)) as client, ThreadPoolExecutor(7) as callers:
            self.assertEqual(len(instances), 2)
            jobs = [
                callers.submit(client.post, "/v1/screen", json=BODY, headers=HEADERS)
                for _ in range(6)
            ]
            try:
                deadline = time.monotonic() + 3
                while client.app.state.pending < 6 and time.monotonic() < deadline:
                    time.sleep(0.01)
                self.assertEqual(client.app.state.pending, 6)
                self.assertEqual(client.get("/health/ready").status_code, 200)
                self.assertEqual(
                    client.post("/v1/screen", json=BODY, headers=HEADERS).status_code, 503
                )
            finally:
                release.set()
            self.assertEqual([job.result().status_code for job in jobs], [200] * 6)
            self.assertEqual(maximum, 2)


if __name__ == "__main__":
    unittest.main()

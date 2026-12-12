"""Start a local-only, non-client security service."""

from local_guardrails.engine import disable_outbound

disable_outbound()

import uvicorn  # noqa: E402

from local_guardrails.main import create_app  # noqa: E402

uvicorn.run(create_app(), host="0.0.0.0", port=8012, access_log=False, log_level="warning")

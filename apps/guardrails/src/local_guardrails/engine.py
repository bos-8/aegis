"""Fail-closed local guard orchestration and offline runtime boundary."""

import logging
import socket
from contextvars import ContextVar
from pathlib import Path

from local_guardrails.contracts import SafePart, ScreenRequest, ScreenResponse
from local_guardrails.extract import ExtractionLimit, extract_local
from local_guardrails.policy import instruction_override
from local_guardrails.privacy import Masker, normalize

SOURCE_TEXTS: ContextVar[tuple[str, ...]] = ContextVar("source_texts", default=())
GUARD_STATE: ContextVar[dict | None] = ContextVar("guard_state", default=None)


def disable_outbound() -> None:
    """The guard is a server, never a network client; acceptance also uses network none."""

    def denied(*_args, **_kwargs):
        raise OSError("Outbound networking is disabled in local guards")

    socket.socket.connect = denied
    socket.socket.connect_ex = denied
    socket.socket.sendto = denied
    socket.create_connection = denied


class LocalEngine:
    def __init__(self, models: Path, config: Path, manifest: Path):
        from nemoguardrails import Guardrails, RailsConfig
        from nemoguardrails.actions import action
        from nemoguardrails.actions.rail_outcome import RailOutcome

        from local_guardrails.models import InjectionDetector, PiiDetector, verify_artifacts

        verify_artifacts(models, manifest)
        self.injection = InjectionDetector(models)
        self.pii = PiiDetector(models)
        self.rails = Guardrails(RailsConfig.from_path(str(config)), use_iorails=False)

        @action(name="local_injection_check", is_system_action=True)
        async def local_check(context=None):
            try:
                # The context variable binds both original and masked text to this request.
                texts = SOURCE_TEXTS.get()
                if not texts:
                    raise ValueError("Missing local guard context")
                # Always evaluate the real model; deterministic patterns cover
                # selected short instructions which that classifier can miss.
                score = max(self.injection.score(text) for text in texts)
                if score >= 0.5 or any(instruction_override(text) for text in texts):
                    return RailOutcome.block(reason="local_injection")
                return RailOutcome.allow()
            except Exception:
                state = GUARD_STATE.get()
                if state is not None:
                    state["failed"] = True
                return RailOutcome.block(reason="local_guard_unavailable")

        self.rails.register_action(local_check, name="local_injection_check")

    async def screen(self, request: ScreenRequest) -> ScreenResponse:
        from nemoguardrails.rails.llm.options import RailStatus, RailType

        if any(part.classification == "internal_only" for part in request.parts):
            return ScreenResponse(status="block", reason="classification")
        masker = Masker(self.pii)
        safe = []
        prepared = []
        for part in request.parts:
            text = part.text
            for attachment in part.attachments:
                content = extract_local(attachment.name, attachment.content)
                text += f"\n\nAttachment: {attachment.name}\n{content}"
            prepared.append(normalize(text))
        if any(len(text) > 120_000 for text in prepared) or sum(map(len, prepared)) > 240_000:
            raise ExtractionLimit("Expanded request budget exceeded")
        for part, original in zip(request.parts, prepared, strict=True):
            masked = masker.mask(
                original, anonymize=request.anonymize, references=tuple(request.references)
            )
            if len(masker.findings) > 4096:
                raise ExtractionLimit("Finding budget exceeded")
            if part.direction in {"system", "output"}:
                # The authenticated server assigns these roles. JailbreakDetect
                # classifies untrusted prompts/retrieval, not completed refusals.
                # Privacy masking above still covers all response/history text.
                safe.append(
                    SafePart(
                        id=part.id,
                        text=masked,
                        findings=masker.findings if request.include_findings else [],
                        masks=masker.masks if request.include_source_spans else [],
                    )
                )
                continue
            source_token = SOURCE_TEXTS.set(tuple(dict.fromkeys((original, masked))))
            state = {"failed": False}
            failure_token = GUARD_STATE.set(state)
            try:
                verdict = await self.rails.check_async(
                    [{"role": "user", "content": masked}],
                    rail_types=[RailType.INPUT],
                )
                if state["failed"]:
                    raise RuntimeError("Local guard unavailable")
                if verdict.status == RailStatus.BLOCKED:
                    return ScreenResponse(status="block", reason="injection")
                if verdict.status != RailStatus.PASSED:
                    raise RuntimeError("Unexpected guard verdict")
            finally:
                SOURCE_TEXTS.reset(source_token)
                GUARD_STATE.reset(failure_token)
            safe.append(
                SafePart(
                    id=part.id,
                    text=masked,
                    findings=masker.findings if request.include_findings else [],
                    masks=masker.masks if request.include_source_spans else [],
                )
            )
        return ScreenResponse(
            status="allow", reason="checked", parts=safe, redactions=dict(masker.counts)
        )


def quiet_libraries() -> None:
    """Do not let inference/rail libraries log documents or model context."""
    for name in (
        "nemoguardrails",
        "gliner",
        "presidio-analyzer",
        "transformers",
        "huggingface_hub",
        "httpx",
        "urllib3",
    ):
        logger = logging.getLogger(name)
        logger.addHandler(logging.NullHandler())
        logger.propagate = False
        logger.setLevel(logging.CRITICAL)

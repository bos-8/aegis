"""Strict, bounded internal API. The caller must enforce business ownership first."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Attachment(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    name: Annotated[str, Field(min_length=1, max_length=255)]
    content: Annotated[str, Field(min_length=4, max_length=27_962_028)]


class TextPart(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]
    text: Annotated[str, Field(max_length=120_000)]
    attachments: Annotated[list[Attachment], Field(max_length=3)] = Field(default_factory=list)
    classification: Literal["ai_allowed", "internal_only"]
    # Only the authenticated application assigns system/completed-response roles.
    direction: Literal["input", "retrieval", "output", "system"] = "input"

    @model_validator(mode="after")
    def untrusted_attachments(self):
        if self.attachments and self.direction in {"system", "output"}:
            raise ValueError("Attachments require untrusted input or retrieval screening")
        return self


class ScreenRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    anonymize: bool = True
    include_findings: bool = False
    include_source_spans: bool = False
    references: Annotated[
        list[Annotated[str, Field(pattern=r"(?i)^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$")]],
        Field(max_length=64),
    ] = Field(default_factory=list)
    parts: Annotated[list[TextPart], Field(min_length=1, max_length=16)]

    @model_validator(mode="after")
    def bounded(self):
        if sum(len(part.text) for part in self.parts) > 240_000:
            raise ValueError("Request exceeds text budget")
        if len({part.id for part in self.parts}) != len(self.parts):
            raise ValueError("Duplicate part identifiers")
        if any(not part.text and not part.attachments for part in self.parts):
            raise ValueError("Empty text part")
        attachments = [file for part in self.parts for file in part.attachments]
        if len(attachments) > 12 or sum(len(file.content) for file in attachments) > 83_886_084:
            raise ValueError("Attachment request budget exceeded")
        return self


class Finding(BaseModel):
    entity: str
    value: str
    placeholder: str
    start: int
    end: int
    source_start: int
    source_end: int


class SourceMask(BaseModel):
    entity: str
    source_start: int
    source_end: int


class SafePart(BaseModel):
    id: str
    text: str
    findings: list[Finding] = Field(default_factory=list)
    masks: list[SourceMask] = Field(default_factory=list)


class ScreenResponse(BaseModel):
    status: Literal["allow", "block"]
    reason: Literal["checked", "classification", "injection"]
    parts: list[SafePart] = Field(default_factory=list)
    redactions: dict[str, int] = Field(default_factory=dict)
    policy_version: Literal["local-v1"] = "local-v1"

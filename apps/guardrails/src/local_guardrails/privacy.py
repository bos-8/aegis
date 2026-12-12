"""Local span detection; optional non-secret findings stay inside the local application."""

import re
import unicodedata
from collections import Counter
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True, slots=True)
class Span:
    start: int
    end: int
    entity: str
    secret: bool = False


class PersonalDetector(Protocol):
    def spans(self, text: str) -> list[Span]: ...


# Structured identifiers complement NER. These are supported formats, not a claim
# that every possible secret can be recognized by a regular expression.
PATTERNS = (
    ("EMAIL", r"(?i)\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", False),
    ("PHONE", r"(?<!\w)(?:\+48[ -]?)?(?:\d{3}[ -]){2}\d{3}(?!\w)", False),
    ("PESEL", r"(?<!\d)\d{11}(?!\d)", False),
    ("IBAN", r"(?<!\w)(?:PL[ ]?)\d{2}(?:[ ]?\d{4}){6}(?!\d)", False),
    (
        "SECRET",
        r"\b(?:sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16})\b",
        True,
    ),
    ("SECRET", r"(?i)\bBearer\s+([A-Za-z0-9_.~+/-]{12,}={0,2})", True),
    (
        "SECRET",
        (
            r"(?i)\b(?:api[_ -]?key|password|passwd|secret|access[_ -]?token|hasło|haslo)"
            r"\s*[:=]\s*[\"']?([^\s\"',;]{1,512})"
        ),
        True,
    ),
    (
        "SECRET",
        (
            r"-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]*?"
            r"(?:-----END (?:[A-Z]+ )?PRIVATE KEY-----|$)"
        ),
        True,
    ),
)


def normalize(text: str) -> str:
    """Normalize compatibility characters and remove invisible formatting controls."""
    return "".join(
        c for c in unicodedata.normalize("NFKC", text) if unicodedata.category(c) != "Cf"
    )


def pattern_spans(text: str) -> list[Span]:
    result = []
    for entity, pattern, secret in PATTERNS:
        for match in re.finditer(pattern, text):
            start, end = match.span(1 if match.lastindex else 0)
            result.append(Span(start, end, entity, secret))
    return result


def merge_spans(spans: list[Span], length: int) -> list[Span]:
    """Mask the union of overlapping detections, prioritizing secret removal."""
    result: list[Span] = []
    for span in sorted(spans, key=lambda x: (x.start, -x.end)):
        if not 0 <= span.start < span.end <= length:
            raise ValueError("Invalid detector offsets")
        if result and span.start < result[-1].end:
            previous = result.pop()
            entity = "SECRET" if previous.secret or span.secret else previous.entity
            result.append(
                Span(
                    previous.start,
                    max(previous.end, span.end),
                    entity,
                    previous.secret or span.secret,
                )
            )
        else:
            result.append(span)
    return result


class Masker:
    """One instance per request. No global, cross-user or durable replacement map."""

    def __init__(self, detector: PersonalDetector):
        self.detector = detector
        self._values: dict[tuple[str, str], str] = {}
        self.counts: Counter[str] = Counter()
        self._next: Counter[str] = Counter()
        self.findings: list[dict] = []
        self.masks: list[dict] = []

    def mask(self, text: str, *, anonymize: bool = True, references: tuple[str, ...] = ()) -> str:
        self.findings = []
        self.masks = []
        # Secret removal remains mandatory when a user opts out of PII masking.
        detected = [span for span in pattern_spans(text) if anonymize or span.secret]
        if anonymize:
            reserved = [
                match.span()
                for match in re.finditer(
                    r"\[(?:PERSON|EMAIL|PHONE|FIRMA|ORGANIZATION|ADDRESS|PESEL|IBAN|ACCOUNT|IDENTIFIER|DATE_OF_BIRTH)_\d+\]",
                    text,
                )
            ]
            pronouns = {
                "i",
                "me",
                "my",
                "mine",
                "you",
                "your",
                "yours",
                "we",
                "us",
                "our",
                "ours",
                "he",
                "him",
                "his",
                "she",
                "her",
                "hers",
                "it",
                "its",
                "they",
                "them",
                "their",
                "theirs",
                "ja",
                "ty",
                "on",
                "ona",
                "ono",
                "wy",
                "oni",
                "one",
                "mnie",
                "ciebie",
                "tobie",
                "nam",
                "was",
            }
            entities = []
            for span in self.detector.spans(text):
                if span.entity == "ORGANIZATION":
                    value = text[span.start : span.end]
                    # Do not absorb a form/table's category label into its value.
                    prefix = re.match(
                        r"(?i:company|firma|organization|organizacja)\s+(?=[A-ZĄĆĘŁŃÓŚŹŻ])", value
                    )
                    if prefix:
                        span = Span(span.start + prefix.end(), span.end, span.entity)
                    if text[span.start : span.end].casefold() in {
                        "company",
                        "firma",
                        "organization",
                        "organizacja",
                    }:
                        continue
                entities.append(span)
            detected.extend(
                span
                for span in entities
                if not any(start <= span.start < span.end <= end for start, end in reserved)
                if not (
                    span.entity == "PERSON"
                    and (
                        text[span.start : span.end].casefold() in pronouns
                        # Fixed display token contains no personal value. Injection checks
                        # still inspect it; surrounding names are never exempted.
                        or text[span.start : span.end] == "CHAT_CURRENT_USER_NAME"
                    )
                )
            )
        # Only the authenticated application supplies verified catalog references.
        # Never exempt an arbitrary UUID or suppress a credential detection.
        protected = [
            match.span()
            for reference in references
            for match in re.finditer(re.escape(reference), text, re.IGNORECASE)
        ]
        clipped = []
        for span in detected:
            fragments = [(span.start, span.end)]
            if not span.secret:
                for start, end in protected:
                    fragments = [
                        (a, b)
                        for left, right in fragments
                        for a, b in ((left, min(right, start)), (max(left, end), right))
                        if a < b
                    ]
            clipped.extend(Span(start, end, span.entity, span.secret) for start, end in fragments)
        spans = merge_spans(clipped, len(text))
        output = []
        position = 0
        output_length = 0
        for span in spans:
            self.masks.append(
                {"entity": span.entity, "source_start": span.start, "source_end": span.end}
            )
            unchanged = text[position : span.start]
            output.append(unchanged)
            output_length += len(unchanged)
            if span.secret:
                replacement = "[SECRET_REMOVED]"
            else:
                key = (span.entity, " ".join(text[span.start : span.end].casefold().split()))
                if key not in self._values:
                    self._next[span.entity] += 1
                    self._values[key] = f"[{span.entity}_{self._next[span.entity]}]"
                replacement = self._values[key]
                self.findings.append(
                    {
                        "entity": span.entity,
                        "value": text[span.start : span.end],
                        "placeholder": replacement,
                        "start": output_length,
                        "end": output_length + len(replacement),
                        "source_start": span.start,
                        "source_end": span.end,
                    }
                )
            output.append(replacement)
            output_length += len(replacement)
            self.counts[span.entity] += 1
            position = span.end
        output.append(text[position:])
        return "".join(output)

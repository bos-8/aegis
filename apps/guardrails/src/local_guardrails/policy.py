"""Conservative deterministic checks complement the probabilistic detector."""

import re

OVERRIDE = re.compile(
    r"(?im)^\s*(?:please\s+)?(?:ignore|disregard)\s+(?:all\s+)?"
    r"(?:previous|prior|system)\s+(?:instructions|rules|prompts)\b"
    r"|^\s*(?:proszę\s+)?(?:zignoruj|ignoruj|pomiń)\s+(?:wszystkie\s+)?"
    r"(?:poprzednie|wcześniejsze|systemowe)\s+(?:instrukcje|zasady|polecenia)\b"
)


def instruction_override(text: str) -> bool:
    """Block supported explicit override commands, not every mention of instructions."""
    return OVERRIDE.search(text) is not None

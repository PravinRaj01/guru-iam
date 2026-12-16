"""Emails and phone numbers out of text before it goes to an AI provider (AI_PLAN.md §9a).

Synapsed's "always" layer: plain regex, run on every outgoing message by the LLM
gateway, so no caller can forget it. Names inside free text are not removed (the
plan's gap 1): the local name models Synapsed uses don't fit a Vercel function.

A phone number here is a run of 8 to 15 digits, optionally starting with +, with
spaces, dots, dashes or brackets between groups. Dates (2026-12-16, 16/12/2026)
and plain counts ("12000 steps", "30 days") are left alone.
"""

import re
from typing import Any

EMAIL_PLACEHOLDER = "[email]"
PHONE_PLACEHOLDER = "[phone]"

_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
# A candidate: starts with + or a digit (or an opening bracket), ends with a
# digit, and has at least 8 characters between. Digit counting happens below.
_PHONE_CANDIDATE = re.compile(r"(?<![\w/+])(?:\+|\()?\d[\d\s().-]{6,}\d(?![\w/])")
_DATE = re.compile(r"^\d{4}[-./]\d{1,2}[-./]\d{1,2}$|^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$")


def _phone(match: re.Match[str]) -> str:
    candidate = match.group(0)
    digits = sum(c.isdigit() for c in candidate)
    if not 8 <= digits <= 15 or _DATE.match(candidate.strip()):
        return candidate
    # A bare run of digits with no separators and no + is more often a count or
    # an id than a phone number, unless it looks like a local mobile (0 + 9-10).
    if candidate.isdigit() and not (candidate.startswith("0") and 9 <= digits <= 11):
        return candidate
    return PHONE_PLACEHOLDER


def scrub_text(text: str) -> str:
    """`text` with emails and phone numbers replaced by placeholders."""
    if not text:
        return text
    text = _EMAIL.sub(EMAIL_PLACEHOLDER, text)
    return _PHONE_CANDIDATE.sub(_phone, text)


def _scrub_content(content: Any) -> Any:
    if isinstance(content, str):
        return scrub_text(content)
    if isinstance(content, list):  # OpenAI content parts: [{"type": "text", "text": ...}, ...]
        parts = []
        for part in content:
            if (
                isinstance(part, dict)
                and part.get("type") == "text"
                and isinstance(part.get("text"), str)
            ):
                part = {**part, "text": scrub_text(part["text"])}
            parts.append(part)
        return parts
    return content


def scrub_messages(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Copies of chat messages with their text scrubbed. Tool-call arguments are
    left as they are: they are the model's own output, sent back to it."""
    return [
        {**m, "content": _scrub_content(m["content"])} if "content" in m else dict(m)
        for m in messages
    ]

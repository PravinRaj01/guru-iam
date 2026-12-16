"""Community content moderation, run on the server before a post or comment is
saved, so the client can't skip it.

A port of the rule-based layer of the `moderate-content` Edge Function, with
the same patterns and messages. The Edge Function also asked Gemini for a
second opinion when its key was set; that layer moves with the AI gateway
(#8).
"""

import re

_NEGATIVE = [
    re.compile(p, re.IGNORECASE)
    for p in (
        r"\b(stupid|idiot|loser|failure|worthless|pathetic)\b",
        r"\b(kill yourself|kys|die|hate you)\b",
        r"\b(f[u*]ck|sh[i*]t|damn|hell)\b",
        r"\b(useless|hopeless|waste)\b",
    )
]

_SPAM = [
    re.compile(r"(.)\1{5,}"),  # the same character six times or more
    re.compile(r"https?://", re.IGNORECASE),
    re.compile(r"\b(buy|sell|click|subscribe|follow me)\b", re.IGNORECASE),
]

_UPPER = re.compile(r"[A-Z]")

NEGATIVE_REASON = (
    "Content contains inappropriate language. Please keep messages supportive and constructive."
)
SPAM_REASON = "Content appears to be spam. Please share genuine recovery experiences."
CAPS_REASON = "Please avoid using excessive capital letters."
EMPTY_REASON = "Content cannot be empty"


def moderation_problem(text: str) -> str | None:
    """Why `text` can't be posted, or None when it's fine."""
    if not text or not text.strip():
        return EMPTY_REASON
    if any(p.search(text) for p in _NEGATIVE):
        return NEGATIVE_REASON
    if any(p.search(text) for p in _SPAM):
        return SPAM_REASON
    if len(text) > 20 and len(_UPPER.findall(text)) / len(text) > 0.7:
        return CAPS_REASON
    return None

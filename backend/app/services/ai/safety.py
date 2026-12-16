"""Layer 0 (AI_PLAN.md §3). For now, the input sanitiser the Edge Functions
used; the coach's crisis keywords and resources join it in the coach PR."""

import re

# Role markers and chat-template tokens a user could type to pose as the
# system or the assistant. User text also goes in its own message, never
# inside the instructions, so this is a second line, as before.
_ROLE_MARKERS = re.compile(
    r"system:|assistant:|<\|im_start\|>|<\|im_end\|>|\[INST\]|\[/INST\]", re.IGNORECASE
)


def sanitize_input(text: str | None, max_length: int) -> str:
    """`text` cut to `max_length` characters, without role markers or template
    tokens, and stripped. Empty when nothing is left."""
    if not text:
        return ""
    return _ROLE_MARKERS.sub("", text[:max_length]).strip()

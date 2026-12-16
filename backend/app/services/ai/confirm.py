"""Server-side confirmation of destructive actions (AI_PLAN.md §6.4).

A delete, or an edit whose new text the user didn't write, is saved as
`pending_action` in the reply's metadata instead of running. Before routing
the next message, Layer 1 checks the conversation's last message:
- a plain yes (English, Malay or Tamil) runs the action, without a model
  deciding anything; the model only words the reply
- anything else drops it, and the message is routed as usual.

A pending action therefore lasts exactly one message. Running it checks
again that the item exists and belongs to the user, so a pending action
can't reach anyone else's rows, whoever wrote the metadata.
"""

import re
from typing import Any

from app.models.chat import ChatMessage

PENDING_KEY = "pending_action"

_AFFIRMATIVE = frozenset(
    {
        # English
        "yes", "yeah", "yep", "yup", "y", "ok", "okay", "sure", "confirm", "confirmed",
        "go ahead", "do it", "please do", "yes please", "please", "correct", "right",
        "delete it", "change it", "go for it",
        # Malay
        "ya", "ye", "yer", "boleh", "betul", "setuju", "teruskan", "ok lah", "boleh lah",
        "ya betul",
        # Tamil, in script and romanised
        "ஆம்", "ஆமாம்", "சரி", "சரி தான்", "aamam", "aama", "aam", "sari", "seri", "saringa",
    }
)  # fmt: skip
_NEGATIVE = re.compile(
    r"\b(no|not|don'?t|do not|cancel|stop|wait|never|nope|tak|tidak|jangan|batal|illa|illai|"
    r"vendam|venam)\b|வேண்டாம்|இல்லை",
    re.IGNORECASE,
)
_FILLER = re.compile(r"[\s,.!?:;'\"]+")


def pending_from(history: list[ChatMessage]) -> dict[str, Any] | None:
    """The pending action on the conversation's last message, if it's the
    coach's reply and has one."""
    if not history:
        return None
    last = history[-1]
    if last.role != "assistant":
        return None
    pending = (last.metadata_ or {}).get(PENDING_KEY)
    if isinstance(pending, dict) and pending.get("tool") and pending.get("target_id"):
        return pending
    return None


def is_affirmative(message: str) -> bool:
    """A short, plain yes. "yes but keep it", "no", or a new question isn't."""
    if _NEGATIVE.search(message):
        return False
    words = _FILLER.sub(" ", message.lower()).strip()
    if not words or len(words.split()) > 4:
        return False
    if words in _AFFIRMATIVE:
        return True
    # "yes, delete it please", "ok go ahead": every part is a yes word.
    parts = words.split()
    phrases = {p for p in _AFFIRMATIVE if " " in p}
    joined = " ".join(parts)
    for phrase in phrases:
        joined = joined.replace(phrase, "")
    return all(p in _AFFIRMATIVE for p in joined.split())


_QUESTIONS = {
    "delete_goal": 'Should I delete the goal "{title}"?',
    "update_goal": 'Should I change the goal "{title}"?',
    "delete_journal_entry": 'Should I delete the journal entry "{title}"?',
    "edit_journal_entry": 'Should I change the journal entry "{title}"?',
}


def question(pending: dict[str, Any]) -> str:
    """The question to ask when no model could word it."""
    template = _QUESTIONS.get(str(pending.get("tool")), "Should I go ahead?")
    return template.format(title=pending.get("target_title") or "") + " Reply yes to confirm."

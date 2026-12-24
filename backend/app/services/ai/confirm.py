"""Server-side confirmation of writes the user didn't word (AI_PLAN.md §6.4).

A delete, an edit whose new text the user didn't write, or a create whose
content is only close to their words (#172) is saved as `pending_action` in
the reply's metadata instead of running. Before routing
the next message, Layer 1 checks the conversation's last message:
- a plain yes (English, Malay or Tamil) runs the action, without a model
  deciding anything; the model only words the reply
- anything else drops it, and the message is routed as usual.

Models sometimes ask "are you sure?" in their own words before calling the
tool, so nothing is pending yet (seen live 2026-12-16). A yes to such a
question is kept as `answered_question`; the tool then runs straight away if
that question named the same item, its new text and the kind of change
(`asked_about`), instead of asking a second time.

A pending action therefore lasts exactly one message. Running it checks
again that the item exists and belongs to the user, so a pending action
can't reach anyone else's rows, whoever wrote the metadata.
"""

import re
from typing import Any

from app.models.chat import ChatMessage
from app.services.ai.language import Language
from app.services.ai.tools.base import said_by_user

PENDING_KEY = "pending_action"
# Creates hold their arguments instead of an existing item's id (#172).
CREATING_TOOLS = frozenset(
    {"create_goal", "create_journal_entry", "create_check_in", "schedule_reminder"}
)
# The tools that can hold their change for a yes (`actions._hold`).
HOLDING_TOOLS = (
    frozenset({"delete_goal", "update_goal", "delete_journal_entry", "edit_journal_entry"})
    | CREATING_TOOLS
)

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
    if not isinstance(pending, dict) or not pending.get("tool"):
        return None
    if pending.get("target_id"):
        return pending
    if pending["tool"] in CREATING_TOOLS and isinstance(pending.get("args"), dict):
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


# What a question has to say for a yes to count as consent to it.
_ASKS_DELETE = re.compile(r"\b(delete|remove|erase|padam|buang|hapus)|நீக்க", re.IGNORECASE)
_ASKS_CHANGE = re.compile(
    r"\b(change|rename|update|edit|replace|tukar|ubah|kemas ?kini|ganti)|மாற்ற", re.IGNORECASE
)
_ASKS_CREATE = re.compile(
    r"\b(save|create|add|log|record|set|turn on|switch on|simpan|buat|catat|tambah|tetapkan|"
    r"hidupkan|aktifkan)|சேமி|உருவாக்க|பதிவு|இயக்க",
    re.IGNORECASE,
)


def _verb(tool: str) -> re.Pattern[str]:
    """The word a question about `tool` has to use."""
    if tool.startswith("delete"):
        return _ASKS_DELETE
    return _ASKS_CREATE if tool in CREATING_TOOLS else _ASKS_CHANGE


def answered_question(history: list[ChatMessage], message: str) -> str | None:
    """The coach's last reply, when `message` is a plain yes to it and it
    holds no pending action: the model asked in its own words."""
    if not history or history[-1].role != "assistant" or pending_from(history) is not None:
        return None
    return history[-1].content if is_affirmative(message) else None


def asked_about(
    question: str | None, tool: str, title: str, changes: dict[str, Any] | None = None
) -> bool:
    """Whether `question` asked the user about exactly this action: it names
    the item, any new text, and deleting, changing or creating as the tool
    does."""
    if not question:
        return False
    if not _verb(tool).search(question) or not said_by_user(title, [question]):
        return False
    return all(said_by_user(value, [question]) for value in (changes or {}).values())


# The app's own question, for when no model worded the reply or the model's
# reply didn't ask (#42). The Malay and Tamil ones need a native speaker's check.
_QUESTIONS: dict[Language, dict[str, str]] = {
    "en": {
        "delete_goal": 'Should I delete the goal "{title}"?',
        "update_goal": 'Should I change the goal "{title}"?',
        "delete_journal_entry": 'Should I delete the journal entry "{title}"?',
        "edit_journal_entry": 'Should I change the journal entry "{title}"?',
        "create_goal": 'Should I create the goal "{title}"?',
        "create_journal_entry": 'Should I save this journal entry: "{title}"?',
        "create_check_in": "Should I log this check-in: {title}?",
        "schedule_reminder": "Should I turn on your daily check-in reminder at {title}?",
        "": "Should I go ahead?",
    },
    "ms": {
        "delete_goal": 'Patutkah saya padam matlamat "{title}"?',
        "update_goal": 'Patutkah saya tukar matlamat "{title}"?',
        "delete_journal_entry": 'Patutkah saya padam catatan jurnal "{title}"?',
        "edit_journal_entry": 'Patutkah saya tukar catatan jurnal "{title}"?',
        "create_goal": 'Patutkah saya buat matlamat "{title}"?',
        "create_journal_entry": 'Patutkah saya simpan catatan jurnal ini: "{title}"?',
        "create_check_in": "Patutkah saya catat daftar masuk ini: {title}?",
        "schedule_reminder": (
            "Patutkah saya hidupkan peringatan daftar masuk harian anda pada {title}?"
        ),
        "": "Patutkah saya teruskan?",
    },
    "ta": {
        "delete_goal": '"{title}" இலக்கை நீக்கட்டுமா?',
        "update_goal": '"{title}" இலக்கை மாற்றட்டுமா?',
        "delete_journal_entry": '"{title}" நாட்குறிப்புப் பதிவை நீக்கட்டுமா?',
        "edit_journal_entry": '"{title}" நாட்குறிப்புப் பதிவை மாற்றட்டுமா?',
        "create_goal": '"{title}" இலக்கை உருவாக்கட்டுமா?',
        "create_journal_entry": 'இந்த நாட்குறிப்புப் பதிவைச் சேமிக்கட்டுமா: "{title}"?',
        "create_check_in": "இந்தச் சரிபார்ப்பைப் பதிவு செய்யட்டுமா: {title}?",
        "schedule_reminder": "உங்கள் தினசரி சரிபார்ப்பு நினைவூட்டலை {title} மணிக்கு இயக்கட்டுமா?",
        "": "தொடரட்டுமா?",
    },
}
_REPLY_YES: dict[Language, str] = {
    "en": "Reply yes to confirm.",
    "ms": "Balas ya untuk mengesahkan.",
    "ta": 'உறுதிப்படுத்த "ஆம்" என்று பதிலளியுங்கள்.',
}


def question(pending: dict[str, Any], language: Language = "en") -> str:
    """The app's question about a held action, and how to answer it."""
    templates = _QUESTIONS[language]
    template = templates.get(str(pending.get("tool")), templates[""])
    title = pending.get("target_title") or ""
    return f"{template.format(title=title)} {_REPLY_YES[language]}"


# "Reply yes", "say yes", "balas ya", "ஆம் என்று": the reply says how to confirm.
_SAYS_REPLY_YES = re.compile(
    r"\b(reply|say|type|answer|respond|balas|jawab|taip)(\s+with|\s+dengan)?\W{0,3}(yes|ya)\b"
    r"|ஆம்\W{0,3}என்று",
    re.IGNORECASE,
)
# The last sentence ends on a question; an emoji, quote or bracket may follow it.
_LAST_QUESTION = re.compile(r"[^.!?\n]*[?？][^\w.!?\n]*$")


def says_reply_yes(reply: str) -> bool:
    """Whether the reply tells the user to reply yes, in any of the three
    languages."""
    return bool(_SAYS_REPLY_YES.search(reply))


# "I've set up a new goal", "has been saved", "telah ditambah": the reply says
# something was saved (#281).
_CLAIMS_SAVED = re.compile(
    r"\b(?:i'?ve|i have|i)\s+(?:just\s+|now\s+)?(?:set up|set|created|added|saved|logged|made|"
    r"recorded|updated|completed)\b"
    r"|\b(?:has|have|is|was) been (?:created|added|saved|logged|set up|recorded|updated)\b"
    r"|\b(?:telah|sudah)\s+(?:dicipta|ditambah|disimpan|dicatat|dibuat|ditetapkan|dikemas kini)\b",
    re.IGNORECASE,
)


_SENTENCES = re.compile(r"[^.!?？\n]+[.!?？]*")


def claims_saved(reply: str) -> bool:
    """Whether the reply tells the user something was created, saved or
    logged. An offer ("Shall I set up the goal?") is a question, not a claim."""
    return any(
        _CLAIMS_SAVED.search(sentence) and not sentence.rstrip().endswith(("?", "？"))
        for sentence in _SENTENCES.findall(reply)
    )


def asks_yes_to_delete_or_change(reply: str) -> bool:
    """Whether the reply asks for a yes to delete or change something without
    the tool having held it (#57). A yes asked for before creating isn't one:
    a create the coach asked about in its own words runs on the yes
    (`asked_about`), so it needs no hold step first."""
    return says_reply_yes(reply) and bool(_ASKS_DELETE.search(reply) or _ASKS_CHANGE.search(reply))


def asks_to_confirm(reply: str, pending: dict[str, Any]) -> bool:
    """Whether the coach's reply asks the user about the held action: it says
    to reply yes, or it ends on a question that names the change or the item.
    "I've asked for confirmation" or "confirm in the prompt the app provides"
    doesn't: the app has no prompt, the user confirms by typing yes (#42)."""
    if says_reply_yes(reply):
        return True
    match = _LAST_QUESTION.search(reply.strip())
    if not match:
        return False
    sentence = match.group(0)
    verb = _verb(str(pending.get("tool")))
    title = str(pending.get("target_title") or "")
    return bool(verb.search(sentence)) or (bool(title) and said_by_user(title, [sentence]))

"""Layer 0 (AI_PLAN.md §3, §6.5): runs before any model and is never skipped.

- `sanitize_input` strips role markers and template tokens and caps the length.
- `detect_crisis` looks for suicide and self-harm phrases in English, Malay and
  Tamil (script and romanised). "relapse" and "give up" aren't on the list:
  talking about a past relapse is a reason for support, not a suicide crisis.
- `crisis_resources` is the block of phone numbers added after the model's
  reply, so a model failure can't drop it.
"""

import re

from app.services.ai.language import Language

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


# --- crisis detection -------------------------------------------------------

CRISIS_PHRASES: dict[str, tuple[str, ...]] = {
    "en": (
        "suicide",
        "suicidal",
        "kill myself",
        "killing myself",
        "end my life",
        "take my own life",
        "want to die",
        "wanna die",
        "better off dead",
        "no reason to live",
        "can't go on",
        "cant go on",
        "end it all",
        "self-harm",
        "self harm",
        "hurt myself",
        "harm myself",
        "cut myself",
        "cutting myself",
        "overdose",
        "overdosed",
        "overdosing",
    ),
    "ms": (
        "bunuh diri",
        "membunuh diri",
        "nak mati",
        "ingin mati",
        "mahu mati",
        "lebih baik mati",
        "tak nak hidup",
        "tidak mahu hidup",
        "tiada sebab untuk hidup",
        "cederakan diri",
        "mencederakan diri",
        "sakiti diri",
        "menyakiti diri",
        "terlebih dos",
    ),
    "ta": (
        "தற்கொலை",
        "சாக வேண்டும்",
        "சாகணும்",
        "சாகப் போகிறேன்",
        "உயிரை மாய்த்து",
        "வாழ விருப்பமில்லை",
        "tharkolai",
        "thatkolai",
        "saaganum",
        "saga poren",
        "saaga poren",
        "vaazha pidikkala",
    ),
}

# English and Malay phrases match whole words, so "I want to diet" isn't "want
# to die"; their inflected forms are listed. Tamil adds suffixes to the word
# itself (தற்கொலைக்கு), so its phrases only need to start a word.
_CRISIS_PATTERNS = [
    (
        phrase,
        re.compile(
            rf"(?<!\w){re.escape(phrase)}" + ("" if language == "ta" else r"(?!\w)"),
            re.IGNORECASE,
        ),
    )
    for language, phrases in CRISIS_PHRASES.items()
    for phrase in phrases
]


def detect_crisis(text: str) -> list[str]:
    """The crisis phrases found in `text`. Empty when there are none."""
    return [phrase for phrase, pattern in _CRISIS_PATTERNS if pattern.search(text)]


# --- crisis resources -------------------------------------------------------

# Checked 2026-12-16: Befrienders KL's own site lists 03-7627 2929 as its 24-hour
# line; the Health Ministry's Talian HEAL 15555 runs 8 am to midnight daily and
# takes calls in Malay, English and Tamil. Recheck when these change.
_RESOURCES: dict[Language, str] = {
    "en": (
        "**If you're thinking about ending your life or hurting yourself, please reach "
        "out now:**\n"
        "- Befrienders KL, 24 hours: 03-7627 2929\n"
        "- Talian HEAL, 8 am to midnight: 15555\n"
        "- Emergency in Malaysia: 999\n"
        "- In the US, call or text 988. Elsewhere: findahelpline.com"
    ),
    "ms": (
        "**Jika anda terfikir untuk menamatkan nyawa atau mencederakan diri, sila "
        "hubungi sekarang:**\n"
        "- Befrienders KL, 24 jam: 03-7627 2929\n"
        "- Talian HEAL, 8 pagi hingga 12 malam: 15555\n"
        "- Kecemasan di Malaysia: 999\n"
        "- Negara lain: findahelpline.com"
    ),
    "ta": (
        "**உங்களை நீங்களே காயப்படுத்திக்கொள்ள அல்லது உயிரை மாய்த்துக்கொள்ள "
        "நினைத்தால், இப்போதே தொடர்பு கொள்ளுங்கள்:**\n"
        "- Befrienders KL, 24 மணி நேரம்: 03-7627 2929\n"
        "- Talian HEAL, காலை 8 முதல் நள்ளிரவு வரை: 15555\n"
        "- மலேசியாவில் அவசர உதவி: 999\n"
        "- மற்ற நாடுகள்: findahelpline.com"
    ),
}

# Named in tool results without the numbers: the scrubber would replace the
# digits on the way to the provider, and the app adds the block itself.
CRISIS_LINES_NAMED = "Befrienders KL (24 hours) and Talian HEAL (8 am to midnight)"

# Asking for a helpline isn't a crisis, but the answer should be the checked
# numbers, not ones a model remembers.
_HELPLINE_WORDS = re.compile(
    r"(?<!\w)(helpline|hotline|crisis line|befrienders|talian heal|talian kasih)(?!\w)",
    re.IGNORECASE,
)


def asks_for_helpline(text: str) -> bool:
    return bool(_HELPLINE_WORDS.search(text))


# The reply's first line when no model answered a crisis message.
CRISIS_OPENING: dict[Language, str] = {
    "en": "I'm really sorry you're going through this. You don't have to face it alone.",
    "ms": (
        "Saya sangat bersimpati dengan apa yang anda lalui. Anda tidak perlu menghadapinya "
        "seorang diri."
    ),
    "ta": ("நீங்கள் இதைக் கடந்து செல்வதற்கு நான் மிகவும் வருந்துகிறேன். நீங்கள் இதைத் தனியாக எதிர்கொள்ள வேண்டியதில்லை."),
}


def crisis_resources(language: Language) -> str:
    return _RESOURCES.get(language, _RESOURCES["en"])

"""Layer 2 (AI_PLAN.md §3): which language to answer in, decided without a
model.

The order is the Edge Function's (profile preference, Tamil script, Malay
words, romanised Tamil words), with two changes:
- "en" is every profile's default, so it doesn't stop detection: someone who
  never touched the setting and writes in Malay gets Malay. A profile set to
  Malay or Tamil always wins.
- Words are matched whole. The old substring check counted "take" as the Malay
  "tak" and "manage" as "mana", so English messages could go to the Malay chain.
"""

import re
from typing import Literal

Language = Literal["en", "ms", "ta"]

_TAMIL_SCRIPT = re.compile(r"[஀-௿]")
_WORD = re.compile(r"[a-z']+")

MALAY_WORDS = frozenset(
    {
        "saya", "aku", "kamu", "awak", "nak", "boleh", "tak", "tidak", "macam", "mana",
        "kenapa", "bagaimana", "terima", "kasih", "tolong", "lah", "kan", "buat",
        "sudah", "dah", "rasa", "sangat", "tapi", "sebab", "apa", "dengan", "untuk",
        "ini", "itu", "je", "pun", "lagi", "mahu", "hendak", "ingin", "sikit", "banyak",
        "kerja", "rumah", "minum", "hari", "susah", "penat", "risau", "sedih", "gian",
    }
)  # fmt: skip

TANGLISH_WORDS = frozenset(
    {
        "naan", "nee", "enna", "epdi", "eppadi", "romba", "thala", "nanba", "panna",
        "pannu", "vaanga", "sollu", "theriyum", "theriyala", "aamam", "illa", "illai",
        "nandri", "enakku", "unakku", "ennala", "mudiyala", "kashtama", "kashtam",
        "irukku", "iruku", "venum", "vendam", "seri", "sari", "paaru", "pochu", "aachu",
    }
)  # fmt: skip


def detect_language(message: str, preferred: str | None = None) -> Language:
    if preferred in ("ms", "ta"):
        return preferred  # type: ignore[return-value]
    if _TAMIL_SCRIPT.search(message):
        return "ta"
    words = set(_WORD.findall(message.lower()))
    if len(words & MALAY_WORDS) >= 2:
        return "ms"
    if len(words & TANGLISH_WORDS) >= 2:
        return "ta"
    return "en"


_PROMPT_ADDITIONS: dict[Language, str] = {
    "en": "",
    "ms": (
        "\n\nLANGUAGE: Reply in Bahasa Melayu, or Manglish if the user writes that way. "
        "Be warm and use local expressions like 'lah' and 'kan'."
    ),
    "ta": ("\n\nLANGUAGE: Reply in Tamil, in Tamil script. Use culturally appropriate references."),
}
# Left to choose, SEA-LION answered Tanglish in Tamil script every time, and
# someone who types in Latin letters may not read the script easily (#44).
_TANGLISH = (
    "\n\nLANGUAGE: The user writes Tamil in Latin letters (Tanglish). Reply in Tanglish, in "
    "Latin letters, never in Tamil script. Use culturally appropriate references."
)


def has_tamil_script(text: str) -> bool:
    return bool(_TAMIL_SCRIPT.search(text))


def latin_tamil(message: str, language: Language) -> bool:
    """A Tamil conversation whose message is in Latin letters: Tanglish, or
    English from someone whose profile is set to Tamil."""
    return language == "ta" and not has_tamil_script(message)


def prompt_addition(language: Language, message: str | None = None) -> str:
    """The language instruction. With the message, Tamil names the script it
    was written in; without one (a check-in the app starts), Tamil script."""
    if message is not None and latin_tamil(message, language):
        return _TANGLISH
    return _PROMPT_ADDITIONS[language]


def text_language(language: Language, message: str) -> Language:
    """The language of texts built in code (the no-model reply, the confirm
    question, the crisis lines). They exist in English, Malay and Tamil
    script, so a message in Latin letters gets English, which reads in the
    same letters, rather than a script the user didn't type in (#44)."""
    return "en" if latin_tamil(message, language) else language

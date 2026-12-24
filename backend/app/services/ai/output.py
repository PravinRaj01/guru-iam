"""Post-processing of the coach's reply (AI_PLAN.md §3): strip leaked tool
syntax, and build a plain reply when every model failed, so the user still
gets their data, and someone who's struggling still gets something to do.

The support lines are in the user's language. The Malay and Tamil ones need a
native speaker's check, like the crisis texts in `safety.py`."""

import re
from typing import Any

from app.services.ai.language import Language
from app.services.ai.tools.registry import TOOLS, ToolUse

_FUNCTION_TAGS = re.compile(
    r"<function[^>]*>[\s\S]*?</function>|<function=[^>]*>|</function>", re.I
)
_TRACE_LINES = re.compile(r"^(READ|WRITE|CALL)\s+\w+(\s+(READ|WRITE|CALL)\s+\w+)*\s*$", re.M)
_TOOL_NAME_LINES = re.compile(
    r"^\s*(" + "|".join(re.escape(name) for name in TOOLS) + r")(\(.*\))?\s*$", re.M
)
_BLANK_RUNS = re.compile(r"\n{3,}")
# Made-up addresses for pages in the app ("https://app.guru/recovery/goals"):
# there are none, so a markdown link keeps its words and a bare one goes. The
# coach gives buttons with show_app_page instead (#280).
_APP_HOST = r"https?://[^\s/)]*(?:guru|sober|localhost)(?:[^\s)]*[^\s).,!?:;])?"
_APP_MARKDOWN_LINKS = re.compile(rf"\[([^\]\n]+)\]\({_APP_HOST}\)", re.I)
_APP_BARE_LINKS = re.compile(rf"\s*\(?<?{_APP_HOST}>?\)?", re.I)

SUPPORT_OPENING: dict[Language, str] = {
    "en": "That sounds really hard, and I'm glad you reached out. These can help right now:",
    "ms": (
        "Itu kedengaran sangat sukar, dan saya gembira anda menghubungi saya. Ini boleh "
        "membantu sekarang:"
    ),
    "ta": (
        "இது மிகவும் கடினமாக இருக்கிறது என்று புரிகிறது. நீங்கள் என்னிடம் பேசியதில் "
        "மகிழ்ச்சி. இப்போது இவை உதவலாம்:"
    ),
}
# For when no tool gave suggestions, and for Malay and Tamil, since the coping
# tool's own suggestions are in English for the model to translate.
SUPPORT_STEPS: dict[Language, tuple[str, ...]] = {
    "en": (
        "Breathe slowly for a few minutes: in for 4, hold for 7, out for 8",
        "Call or message someone who supports you",
        "Move away from whatever is setting this off, even for a short walk",
        "Open the coping tools in the app",
    ),
    "ms": (
        "Bernafas perlahan selama beberapa minit: tarik 4 saat, tahan 7 saat, hembus 8 saat",
        "Hubungi atau hantar mesej kepada seseorang yang menyokong anda",
        "Jauhkan diri daripada apa yang mencetuskan perasaan ini, walaupun dengan berjalan "
        "sebentar",
        "Buka alat bantu mengatasi dalam aplikasi",
    ),
    "ta": (
        "சில நிமிடங்கள் மெதுவாக மூச்சு விடுங்கள்: 4 வினாடி உள்ளிழுத்து, 7 வினாடி நிறுத்தி, "
        "8 வினாடி வெளியே விடுங்கள்",
        "உங்களுக்கு ஆதரவாக இருக்கும் ஒருவரை அழையுங்கள் அல்லது செய்தி அனுப்புங்கள்",
        "இந்த உணர்வைத் தூண்டும் சூழலிலிருந்து விலகிச் செல்லுங்கள், ஒரு சிறிய நடை கூட உதவும்",
        "செயலியில் உள்ள சமாளிக்கும் கருவிகளைத் திறந்து பாருங்கள்",
    ),
}
HELPED_BEFORE: dict[Language, str] = {
    "en": "What's helped you before: {names}.",
    "ms": "Yang pernah membantu anda: {names}.",
    "ta": "முன்பு உங்களுக்கு உதவியவை: {names}.",
}
PLAN_FOR: dict[Language, str] = {
    "en": "Here's a plan for {what}:",
    "ms": "Ini pelan untuk {what}:",
    "ta": "{what}: இதற்கான திட்டம்:",
}
PLAN_DAYS: dict[Language, str] = {
    "en": "Give it {days} days.",
    "ms": "Beri masa {days} hari.",
    "ta": "இதற்கு {days} நாட்கள் கொடுங்கள்.",
}
MATCHES: dict[Language, str] = {
    "en": "People on a similar journey, who you can find in the Community page:",
    "ms": "Mereka yang melalui perjalanan yang sama, yang boleh anda temui di halaman Komuniti:",
    "ta": "உங்களைப் போன்ற பயணத்தில் இருப்பவர்கள், சமூகப் பக்கத்தில் காணலாம்:",
}
MATCH_DAYS: dict[Language, str] = {
    "en": "{days} days sober",
    "ms": "{days} hari bebas",
    "ta": "{days} நாட்கள்",
}
# Said after a reply built in code, so nobody takes it for the coach's answer.
SHORT_REPLY: dict[Language, str] = {
    "en": "The AI didn't answer just now, so this reply is short. Send another message in a "
    "moment and I can say more.",
    "ms": (
        "AI tidak menjawab sebentar tadi, jadi balasan ini ringkas. Hantar mesej lagi sebentar "
        "nanti dan saya boleh membantu lebih lanjut."
    ),
    "ta": (
        "AI இப்போது பதிலளிக்கவில்லை, அதனால் இந்தப் பதில் சுருக்கமாக உள்ளது. சிறிது நேரம் "
        "கழித்து மீண்டும் செய்தி அனுப்புங்கள்."
    ),
}
# When no tool result can be shown: what was asked decides what's said.
COULD_NOT: dict[str, dict[Language, str]] = {
    "data": {
        "en": "I couldn't get that for you just now. Please try again in a moment.",
        "ms": "Saya tidak dapat memberikannya kepada anda sekarang. Sila cuba lagi sebentar nanti.",
        "ta": "இப்போது அதை உங்களுக்குத் தர முடியவில்லை. சிறிது நேரம் கழித்து மீண்டும் முயலுங்கள்.",
    },
    "action": {
        "en": "I couldn't do that just now, so nothing was changed. Please try again in a moment.",
        "ms": (
            "Saya tidak dapat melakukannya sekarang, jadi tiada apa-apa yang diubah. Sila cuba "
            "lagi sebentar nanti."
        ),
        "ta": (
            "இப்போது அதைச் செய்ய முடியவில்லை, அதனால் எதுவும் மாற்றப்படவில்லை. சிறிது நேரம் "
            "கழித்து மீண்டும் முயலுங்கள்."
        ),
    },
    "chat": {
        "en": "I'm here for you, but I couldn't answer just now. Please try again in a moment.",
        "ms": (
            "Saya ada untuk anda, tetapi saya tidak dapat menjawab sekarang. Sila cuba lagi "
            "sebentar nanti."
        ),
        "ta": (
            "நான் உங்களுடன் இருக்கிறேன், ஆனால் இப்போது பதிலளிக்க முடியவில்லை. சிறிது நேரம் "
            "கழித்து மீண்டும் முயலுங்கள்."
        ),
    },
}
# "all" is the router's "can't tell": the message may be a craving with no
# keyword in it, so it gets a way through as well.
HARD_TIME: dict[Language, str] = {
    "en": "If you're having a hard time right now, try slow breathing, reach out to someone you "
    "trust, or open the coping tools in the app.",
    "ms": (
        "Jika anda sedang bergelut sekarang, cuba bernafas perlahan, hubungi seseorang yang anda "
        "percayai, atau buka alat bantu mengatasi dalam aplikasi."
    ),
    "ta": (
        "இப்போது கடினமாக இருந்தால், மெதுவாக மூச்சு விடுங்கள், நம்பிக்கையான ஒருவரைத் தொடர்பு "
        "கொள்ளுங்கள், அல்லது செயலியில் உள்ள சமாளிக்கும் கருவிகளைத் திறந்து பாருங்கள்."
    ),
}

_SUPPORT_TOOLS = {"suggest_coping_activity", "create_action_plan", "get_community_support_matches"}


def sanitize_output(text: str) -> str:
    text = _FUNCTION_TAGS.sub("", text)
    text = _TRACE_LINES.sub("", text)
    text = _TOOL_NAME_LINES.sub("", text)
    text = _APP_MARKDOWN_LINKS.sub(r"\1", text)
    text = _APP_BARE_LINKS.sub("", text)
    return _BLANK_RUNS.sub("\n\n", text).strip()


def fallback_reply(
    uses: list[ToolUse],
    route: str,
    language: Language = "en",
    *,
    failure_note: str | None = None,
) -> str:
    """The reply for when no model answered. Never a greeting that hides the
    failure. In order: the last support tool result; on a support turn, coping
    steps (not the user's stats or a "Done."); the last other useful result; a
    line that says what couldn't be done. `failure_note` (the user's own model
    failing) is said instead of the generic short-reply line."""
    closing = failure_note or SHORT_REPLY[language]
    good = [use for use in reversed(uses) if use.ok]
    for use in good:
        if use.name in _SUPPORT_TOOLS:
            text = _describe_support(use.name, use.result, language)
            if text:
                return f"{text}\n\n{closing}"
    if route == "support":
        return f"{_support_steps(language, [])}\n\n{closing}"
    for use in good:
        text = _describe(use.name, use.result)
        if text:
            return f"{text}\n\n{failure_note}" if failure_note else text
    if failure_note:
        return failure_note
    if route == "all":
        return f"{COULD_NOT['chat'][language]}\n\n{HARD_TIME[language]}"
    return COULD_NOT.get(route, COULD_NOT["chat"])[language]


def _bullets(items: list[str] | tuple[str, ...]) -> str:
    return "\n".join(f"- {item}" for item in items)


def _support_steps(
    language: Language, helped: list[str], suggestions: list[str] | None = None
) -> str:
    steps = suggestions if language == "en" and suggestions else SUPPORT_STEPS[language]
    text = f"{SUPPORT_OPENING[language]}\n\n{_bullets(steps)}"
    if helped:
        text += "\n\n" + HELPED_BEFORE[language].format(names=", ".join(helped))
    return text


def _describe_support(name: str, result: dict[str, Any], language: Language) -> str | None:
    if name == "suggest_coping_activity":
        return _support_steps(
            language,
            [str(h) for h in result.get("helped_before") or []],
            [str(s) for s in result.get("suggestions") or []],
        )
    if name == "create_action_plan":
        steps = [str(s) for s in result.get("steps") or []]
        if not steps:
            return None
        text = PLAN_FOR[language].format(what=result.get("plan_for") or "") + "\n\n"
        text += "\n".join(steps)
        if result.get("timeline_days"):
            text += "\n\n" + PLAN_DAYS[language].format(days=result["timeline_days"])
        return text
    if name == "get_community_support_matches":
        matches = result.get("matches") or []
        if not matches:
            return None
        lines = [
            f"**{m['pseudonym']}** ({MATCH_DAYS[language].format(days=m['streak_days'])})"
            for m in matches
        ]
        return f"{MATCHES[language]}\n\n{_bullets(lines)}"
    return None


def _describe(name: str, result: dict[str, Any]) -> str | None:
    if name == "get_user_progress":
        text = (
            f"You're {result['days_sober']} days sober. Your current streak is "
            f"{result['current_streak']} days, and you're at level {result['level']} "
            f"with {result['xp']} XP."
        )
        if result.get("days_to_next_milestone"):
            text += f" {result['days_to_next_milestone']} days to your next milestone."
        return text
    if name == "get_active_goals":
        goals = result.get("goals") or []
        if not goals:
            return "You don't have any active goals yet. Would you like to set one?"
        lines = [f"- **{g['title']}**: {g['progress_percent']}% done" for g in goals]
        return "Here are your active goals:\n\n" + "\n".join(lines)
    if name == "get_recent_journal_entries":
        entries = result.get("entries") or []
        if not entries:
            return "You don't have any journal entries yet. Would you like to write one?"
        lines = [f"- **{e['title']}** ({e['date']})" for e in entries]
        return "Here are your recent journal entries:\n\n" + "\n".join(lines)
    if name == "get_recent_moods":
        count = result.get("check_ins_last_7_days") or 0
        if not count:
            return "I don't see any check-ins this week. How are you feeling right now?"
        return f"You've checked in {count} times this week, and your mood is {result['trend']}."
    if result.get("needs_confirmation") or result.get("found") is False:
        return None  # the model was meant to ask; a canned line would be misleading
    for done in ("created", "saved", "completed", "updated", "logged"):
        if result.get(done) is True:
            return "Done. Is there anything else I can help with?"
    return None

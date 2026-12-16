"""Post-processing of the coach's reply (AI_PLAN.md §3): strip leaked tool
syntax, and build a plain reply from the tool results when every model failed,
so the user still gets their data."""

import re
from typing import Any

from app.services.ai.tools.registry import TOOLS, ToolUse

_FUNCTION_TAGS = re.compile(
    r"<function[^>]*>[\s\S]*?</function>|<function=[^>]*>|</function>", re.I
)
_TRACE_LINES = re.compile(r"^(READ|WRITE|CALL)\s+\w+(\s+(READ|WRITE|CALL)\s+\w+)*\s*$", re.M)
_TOOL_NAME_LINES = re.compile(
    r"^\s*(" + "|".join(re.escape(name) for name in TOOLS) + r")(\(.*\))?\s*$", re.M
)
_BLANK_RUNS = re.compile(r"\n{3,}")

GREETING = "I'm here to support you on your recovery journey. How can I help you today?"


def sanitize_output(text: str) -> str:
    text = _FUNCTION_TAGS.sub("", text)
    text = _TRACE_LINES.sub("", text)
    text = _TOOL_NAME_LINES.sub("", text)
    return _BLANK_RUNS.sub("\n\n", text).strip()


def fallback_from_tools(uses: list[ToolUse]) -> str:
    """A reply from the last useful tool result, for when no model answered."""
    for use in reversed(uses):
        if use.ok:
            reply = _describe(use.name, use.result)
            if reply:
                return reply
    return GREETING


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

"""The coach's write tools (AI_PLAN.md §6.2-§6.4). They call the same services
as the app's routes, so a goal completed or an entry written from chat earns
the same achievements.

Finding an item by title asks instead of guessing. Deletes never run on the
first turn: the tool saves a pending action on the reply and the next
message confirms it (`apply_pending`, called from confirm.py). An edit whose
new text the user didn't write themselves waits for confirmation the same way,
and so does a create whose content is only close to the user's words; one
that is mostly the model's isn't saved at all (#172).
If the coach already asked about exactly that change in its own words and the
user said yes, it runs instead of asking twice (`confirm.asked_about`).
"""

import re
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal

from pydantic import Field, ValidationError, field_validator
from sqlalchemy import func, or_, select

from app.models.goals import Goal
from app.models.journal import JournalEntry
from app.models.profile import Profile
from app.schemas.goals import GoalCreate, GoalUpdate
from app.schemas.journal import JournalEntryCreate, JournalEntryUpdate
from app.schemas.recovery import CheckInCreate
from app.services import goals as goal_service
from app.services import journal as journal_service
from app.services import recovery as recovery_service
from app.services.ai import confirm
from app.services.ai.tools.base import (
    Args,
    Match,
    ToolContext,
    ToolError,
    clip,
    day,
    grounding,
    match_title,
    params,
    said_by_user,
    tool,
)

ACTION = {"action", "all"}
MOODS = ("Great", "Good", "Okay", "Struggling", "Difficult")


def _choices(match: Match[Any], title: Any, kind: str, target: str) -> dict[str, Any]:
    names = [title(i) for i in match.candidates[:8]]
    if not names:
        return {"found": False, "note": f"The user has no {kind}s that could match."}
    return {
        "found": False,
        "note": (
            f'No single {kind} matches "{target}". Ask the user which one they mean; '
            "nothing has been changed."
        ),
        "candidates": names,
    }


def _entry_label(entry: JournalEntry) -> str:
    return f"{entry.title or 'Untitled'} ({day(entry.created_at)})"


async def _hold(ctx: ToolContext, action: dict[str, Any], title: str, what: str) -> dict[str, Any]:
    """Saves `action` for the user to confirm, or runs it when their message
    is a yes to the coach's own question about it."""
    if confirm.asked_about(ctx.answered, action["tool"], title, action.get("changes")):
        return await apply_pending(ctx, action)
    if ctx.pending is not None:
        raise ToolError(
            "Another change is already waiting for the user's confirmation. "
            "Ask about that one first."
        )
    ctx.pending = action
    return _confirm_note(what)


async def _active_goals(ctx: ToolContext) -> list[Goal]:
    return list(
        await ctx.db.scalars(
            select(Goal)
            .where(
                Goal.user_id == ctx.user_id,
                or_(Goal.completed.is_(False), Goal.completed.is_(None)),
            )
            .order_by(Goal.created_at.desc())
        )
    )


async def _entries(ctx: ToolContext, on: date | None) -> list[JournalEntry]:
    query = select(JournalEntry).where(JournalEntry.user_id == ctx.user_id)
    if on is not None:
        query = query.where(func.date(JournalEntry.created_at) == on)
    return list(await ctx.db.scalars(query.order_by(JournalEntry.created_at.desc()).limit(50)))


# --- create -------------------------------------------------------------------


# Creates (#172): the server, not the prompt, decides whether to save. The
# member's own words save straight away; words close to theirs (reworded, or
# with a detail they didn't give) wait for a yes, showing what would be saved;
# words that are mostly the model's aren't saved, and the model is told to ask.

# The share of a text's content words that must come from the user's messages
# for it to be offered for a yes rather than refused.
CLOSE_ENOUGH = 0.5

# "Any random one", "you choose", "surprise me", "terpulang": the user left the
# choice to the coach, so a goal it made up is offered for a yes (#281).
_LETS_COACH_PICK = re.compile(
    r"\b(?:any(?:thing)?|random|whatever|surprise me|up to you|your (?:choice|call|pick)|"
    r"you (?:choose|pick|decide)|apa-apa|terpulang|suka hati|"
    r"pilih(?:lah)? (?:untuk saya|sendiri))\b",
    re.IGNORECASE,
)


def lets_coach_pick(ctx: ToolContext) -> bool:
    """Whether the user's latest message leaves the choice to the coach."""
    return bool(ctx.user_texts) and bool(_LETS_COACH_PICK.search(ctx.user_texts[-1]))


def _refused(note: str) -> dict[str, Any]:
    return {"created": False, "needs_input": True, "note": f"{note} Nothing has been saved."}


class CreateGoalArgs(Args):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    target_days: int | None = Field(default=None, ge=1, le=3650)


@tool(
    "create_goal",
    "Create a new recovery goal from what the user said they want. If they haven't said "
    "which goal (for example they only asked to set one), ask them first and don't call "
    "this. Use their words for the title; add target_days only if they gave a number.",
    kind="write",
    routes=ACTION,
    args=CreateGoalArgs,
    parameters=params(
        {
            "title": {"type": "string", "description": "The goal, in the user's words"},
            "description": {"type": "string", "description": "Optional, in the user's words"},
            "target_days": {"type": "integer", "description": "Days, only if the user said"},
        },
        ["title"],
    ),
)
async def create_goal(ctx: ToolContext, args: CreateGoalArgs) -> dict[str, Any]:
    if await _goal_exists(ctx, args.title):
        return {"created": False, "note": f'An active goal "{args.title}" already exists.'}
    # A description the user didn't give is the model's, so it isn't kept.
    if args.description and not said_by_user(args.description, ctx.user_texts):
        args = args.model_copy(update={"description": None})
    days_theirs = args.target_days is None or said_by_user(args.target_days, ctx.user_texts)
    if said_by_user(args.title, ctx.user_texts) and days_theirs:
        return await _save_goal(ctx, args)
    if grounding(args.title, ctx.user_texts) < CLOSE_ENOUGH and not lets_coach_pick(ctx):
        return _refused(
            "The user hasn't said which goal they want. Ask what they'd like to work towards, "
            "and for how many days if they want a target. Don't present a goal as set."
        )
    label = f"{args.title} ({args.target_days} days)" if args.target_days else args.title
    action: dict[str, Any] = {
        "tool": "create_goal",
        "args": args.model_dump(exclude_none=True),
        "target_title": label,
    }
    if args.target_days:
        action["changes"] = {"target_days": args.target_days}
    return await _hold(ctx, action, args.title, f'create the goal "{label}"')


async def _goal_exists(ctx: ToolContext, title: str) -> bool:
    return any(g.title.strip().lower() == title.strip().lower() for g in await _active_goals(ctx))


async def _save_goal(ctx: ToolContext, args: CreateGoalArgs) -> dict[str, Any]:
    if await _goal_exists(ctx, args.title):
        return {"created": False, "note": f'An active goal "{args.title}" already exists.'}
    now = datetime.now(UTC)
    goal = await goal_service.create_goal(
        ctx.db,
        ctx.user_id,
        GoalCreate(
            title=args.title,
            description=args.description,
            target_days=args.target_days,
            start_date=now,
            end_date=now + timedelta(days=args.target_days) if args.target_days else None,
        ),
    )
    return {
        "created": True,
        "goal": {"title": goal.title, "target_days": goal.target_days, "ends": day(goal.end_date)},
    }


class CheckInArgs(Args):
    mood: str
    urge_intensity: int | None = Field(default=None, ge=0, le=10)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("mood")
    @classmethod
    def _known_mood(cls, value: str) -> str:
        for mood in MOODS:
            if value.lower() == mood.lower():
                return mood
        raise ValueError(f"mood must be one of {', '.join(MOODS)}")


@tool(
    "create_check_in",
    "Log a mood check-in. Ask the user how they feel and about any urges first; use the "
    "mood and urge number they gave.",
    kind="write",
    routes=ACTION,
    args=CheckInArgs,
    parameters=params(
        {
            "mood": {"type": "string", "enum": list(MOODS), "description": "How the user feels"},
            "urge_intensity": {"type": "integer", "description": "Urge strength, 0 to 10"},
            "notes": {"type": "string", "description": "Anything else they shared"},
        },
        ["mood"],
    ),
)
async def create_check_in(ctx: ToolContext, args: CheckInArgs) -> dict[str, Any]:
    theirs = (
        said_by_user(args.mood, ctx.user_texts)
        and (args.urge_intensity is None or said_by_user(args.urge_intensity, ctx.user_texts))
        and (not args.notes or said_by_user(args.notes, ctx.user_texts))
    )
    if theirs:
        return await _save_check_in(ctx, args)
    # Not refused: "feeling down" is theirs even when the model maps it to a mood.
    # No words to translate: the question around it may be in any language.
    parts = [args.mood]
    if args.urge_intensity is not None:
        parts.append(f"{args.urge_intensity}/10")
    if args.notes:
        parts.append(f'"{clip(args.notes, 80)}"')
    label = ", ".join(parts)
    action: dict[str, Any] = {
        "tool": "create_check_in",
        "args": args.model_dump(exclude_none=True),
        "target_title": label,
    }
    if args.urge_intensity is not None:
        action["changes"] = {"urge_intensity": args.urge_intensity}
    return await _hold(ctx, action, args.mood, f"log a check-in with {label}")


async def _save_check_in(ctx: ToolContext, args: CheckInArgs) -> dict[str, Any]:
    result = await recovery_service.create_check_in(
        ctx.db,
        ctx.user_id,
        CheckInCreate(mood=args.mood, urge_intensity=args.urge_intensity, notes=args.notes),
    )
    return {
        "saved": True,
        "mood": args.mood,
        "urge_intensity": args.urge_intensity,
        "xp_awarded": result.reward.xp_awarded,
        "current_streak": result.reward.current_streak,
    }


class JournalArgs(Args):
    title: str | None = Field(default=None, max_length=200)
    content: str = Field(min_length=1, max_length=20_000)


@tool(
    "create_journal_entry",
    "Save a journal entry in the user's own words. If they haven't written what it should "
    "say yet (for example they only asked to log something), ask them to write it and "
    "don't call this. Never write the entry for them.",
    kind="write",
    routes=ACTION,
    args=JournalArgs,
    parameters=params(
        {
            "title": {"type": "string", "description": "A short title"},
            "content": {"type": "string", "description": "The entry, as the user wrote it"},
        },
        ["content"],
    ),
)
async def create_journal_entry(ctx: ToolContext, args: JournalArgs) -> dict[str, Any]:
    if await _saved_today(ctx, args.content):
        return {"created": False, "note": "This entry was already saved today."}
    if said_by_user(args.content, ctx.user_texts):
        return await _save_entry(ctx, args)
    if grounding(args.content, ctx.user_texts) < CLOSE_ENOUGH:
        return _refused(
            "The user hasn't written what the entry should say. Ask them to write it in their "
            "own words; don't write it for them."
        )
    preview = clip(args.content, 120) or ""
    return await _hold(
        ctx,
        {"tool": "create_journal_entry", "args": args.model_dump(exclude_none=True),
         "target_title": preview},
        args.content,
        f'save a journal entry saying "{preview}"',
    )  # fmt: skip


async def _saved_today(ctx: ToolContext, content: str) -> bool:
    recent = await ctx.db.scalar(
        select(JournalEntry.id).where(
            JournalEntry.user_id == ctx.user_id,
            JournalEntry.content == content,
            JournalEntry.created_at >= datetime.now(UTC) - timedelta(days=1),
        )
    )
    return recent is not None


async def _save_entry(ctx: ToolContext, args: JournalArgs) -> dict[str, Any]:
    if await _saved_today(ctx, args.content):
        return {"created": False, "note": "This entry was already saved today."}
    title = args.title or f"Journal - {datetime.now(UTC):%d %b %Y}"
    await journal_service.create_journal_entry(
        ctx.db, ctx.user_id, JournalEntryCreate(title=title, content=args.content)
    )
    return {"created": True, "title": title}


async def _apply_create(ctx: ToolContext, tool_name: str, raw: dict[str, Any]) -> dict[str, Any]:
    """Runs a confirmed create. The arguments are checked again, as they come
    back from the message's metadata."""
    try:
        if tool_name == "create_goal":
            goal = CreateGoalArgs.model_validate(raw)
            result = await _save_goal(ctx, goal)
            done = f'Created the goal "{goal.title}".'
        elif tool_name == "schedule_reminder":
            at = _hhmm(ReminderArgs.model_validate(raw).time or "09:00")
            result = await _save_reminder(ctx, at)
            done = f"Turned on the daily check-in reminder at {at}."
        elif tool_name == "create_journal_entry":
            entry = JournalArgs.model_validate(raw)
            result = await _save_entry(ctx, entry)
            done = f'Saved the journal entry "{result.get("title", "")}".'
        else:
            check_in = CheckInArgs.model_validate(raw)
            result = await _save_check_in(ctx, check_in)
            done = f"Logged the check-in ({check_in.mood}); +{result['xp_awarded']} XP."
    except ValidationError:
        return {"done": False, "note": "That couldn't be saved."}
    if result.get("created") is False:
        return {"done": False, "note": result["note"]}
    return {"done": True, "note": done}


# --- change an existing goal ----------------------------------------------------


class GoalTitleArgs(Args):
    goal_title: str = Field(min_length=1, max_length=200)


async def _find_goal(ctx: ToolContext, target: str, active_only: bool) -> Goal | dict[str, Any]:
    if active_only:
        goals = await _active_goals(ctx)
    else:
        goals = list(
            await ctx.db.scalars(
                select(Goal).where(Goal.user_id == ctx.user_id).order_by(Goal.created_at.desc())
            )
        )
    match = match_title(goals, target, lambda g: g.title)
    return (
        match.item if match.item is not None else _choices(match, lambda g: g.title, "goal", target)
    )


@tool(
    "complete_goal",
    "Mark one of the user's goals as completed, when they say they've achieved it.",
    kind="write",
    routes=ACTION,
    args=GoalTitleArgs,
    parameters=params(
        {"goal_title": {"type": "string", "description": "The goal's title"}}, ["goal_title"]
    ),
)
async def complete_goal(ctx: ToolContext, args: GoalTitleArgs) -> dict[str, Any]:
    found = await _find_goal(ctx, args.goal_title, active_only=True)
    if isinstance(found, dict):
        return found
    await goal_service.complete_goal(ctx.db, found)
    return {"completed": True, "goal": found.title}


class UpdateGoalArgs(GoalTitleArgs):
    new_title: str | None = Field(default=None, min_length=1, max_length=200)
    new_description: str | None = Field(default=None, max_length=2000)
    new_target_days: int | None = Field(default=None, ge=1, le=3650)


@tool(
    "update_goal",
    "Change an active goal's title, description or target days. Only call this once the "
    "user has said what the new value should be; ask them first if they haven't. Never "
    "invent the new value.",
    kind="write",
    routes=ACTION,
    args=UpdateGoalArgs,
    parameters=params(
        {
            "goal_title": {"type": "string", "description": "The goal's current title"},
            "new_title": {"type": "string", "description": "The new title"},
            "new_description": {"type": "string", "description": "The new description"},
            "new_target_days": {"type": "integer", "description": "The new target in days"},
        },
        ["goal_title"],
    ),
)
async def update_goal(ctx: ToolContext, args: UpdateGoalArgs) -> dict[str, Any]:
    changes: dict[str, Any] = {}
    if args.new_title:
        changes["title"] = args.new_title
    if args.new_description:
        changes["description"] = args.new_description
    if args.new_target_days:
        changes["target_days"] = args.new_target_days
    if not changes:
        raise ToolError("Nothing to change. Ask the user what they want to change first.")
    found = await _find_goal(ctx, args.goal_title, active_only=True)
    if isinstance(found, dict):
        return found
    if all(said_by_user(v, ctx.user_texts) for v in changes.values()):
        await _apply_goal_changes(ctx, found, changes)
        return {"updated": True, "goal": found.title, "changes": changes}
    return await _hold(
        ctx,
        {"tool": "update_goal", "target_id": str(found.id), "target_title": found.title,
         "changes": changes},
        found.title,
        f'change the goal "{found.title}" to {_describe(changes)}',
    )  # fmt: skip


async def _apply_goal_changes(ctx: ToolContext, goal: Goal, changes: dict[str, Any]) -> None:
    values = GoalUpdate.model_validate(changes).model_dump(exclude_unset=True)
    if "target_days" in values:
        start = goal.start_date or datetime.now(UTC)
        values["end_date"] = start + timedelta(days=values["target_days"])
    await goal_service.update_goal(ctx.db, goal, values)


@tool(
    "delete_goal",
    "Delete one of the user's goals. The app asks the user to confirm before anything is "
    "deleted. If they haven't said which goal, list them and ask.",
    kind="destructive",
    routes=ACTION,
    args=GoalTitleArgs,
    parameters=params(
        {"goal_title": {"type": "string", "description": "The goal's title"}}, ["goal_title"]
    ),
)
async def delete_goal(ctx: ToolContext, args: GoalTitleArgs) -> dict[str, Any]:
    found = await _find_goal(ctx, args.goal_title, active_only=False)
    if isinstance(found, dict):
        return found
    return await _hold(
        ctx,
        {"tool": "delete_goal", "target_id": str(found.id), "target_title": found.title},
        found.title,
        f'delete the goal "{found.title}"',
    )


# --- change an existing journal entry ----------------------------------------


class EntryArgs(Args):
    entry_title: str = Field(min_length=1, max_length=200)
    entry_date: date | None = None


ENTRY_PARAMS = {
    "entry_title": {"type": "string", "description": "The entry's title"},
    "entry_date": {
        "type": "string",
        "description": "The entry's date, YYYY-MM-DD, when two entries share a title",
    },
}


async def _find_entry(ctx: ToolContext, args: EntryArgs) -> JournalEntry | dict[str, Any]:
    entries = await _entries(ctx, args.entry_date)
    match = match_title(entries, args.entry_title, lambda e: e.title)
    if match.item is not None:
        return match.item
    return _choices(match, _entry_label, "journal entry", args.entry_title)


class EditEntryArgs(EntryArgs):
    new_title: str | None = Field(default=None, min_length=1, max_length=200)
    new_content: str | None = Field(default=None, min_length=1, max_length=20_000)


@tool(
    "edit_journal_entry",
    "Change a journal entry's title or text. Only call this once the user has said what the "
    "new title or text should be; ask them first if they haven't. Never invent the new text.",
    kind="write",
    routes=ACTION,
    args=EditEntryArgs,
    parameters=params(
        {
            **ENTRY_PARAMS,
            "new_title": {"type": "string", "description": "The new title"},
            "new_content": {"type": "string", "description": "The new text, in the user's words"},
        },
        ["entry_title"],
    ),
)
async def edit_journal_entry(ctx: ToolContext, args: EditEntryArgs) -> dict[str, Any]:
    changes = {k: v for k, v in (("title", args.new_title), ("content", args.new_content)) if v}
    if not changes:
        raise ToolError("Nothing to change. Ask the user what the new title or text should be.")
    found = await _find_entry(ctx, args)
    if isinstance(found, dict):
        return found
    if all(said_by_user(v, ctx.user_texts) for v in changes.values()):
        await _apply_entry_changes(ctx, found, changes)
        return {"updated": True, "entry": _entry_label(found)}
    return await _hold(
        ctx,
        {"tool": "edit_journal_entry", "target_id": str(found.id),
         "target_title": _entry_label(found), "changes": changes},
        found.title or "",
        f'change the journal entry "{_entry_label(found)}" to {_describe(changes)}',
    )  # fmt: skip


async def _apply_entry_changes(
    ctx: ToolContext, entry: JournalEntry, changes: dict[str, Any]
) -> None:
    values = JournalEntryUpdate.model_validate(changes).model_dump(exclude_unset=True)
    await journal_service.update_journal_entry(ctx.db, entry, values)


@tool(
    "delete_journal_entry",
    "Delete one of the user's journal entries. The app asks the user to confirm before "
    "anything is deleted. If they haven't said which entry, list recent ones and ask.",
    kind="destructive",
    routes=ACTION,
    args=EntryArgs,
    parameters=params(ENTRY_PARAMS, ["entry_title"]),
)
async def delete_journal_entry(ctx: ToolContext, args: EntryArgs) -> dict[str, Any]:
    found = await _find_entry(ctx, args)
    if isinstance(found, dict):
        return found
    label = _entry_label(found)
    return await _hold(
        ctx,
        {"tool": "delete_journal_entry", "target_id": str(found.id), "target_title": label},
        found.title or "",
        f'delete the journal entry "{label}"',
    )


# --- other actions ------------------------------------------------------------


class CopingArgs(Args):
    activity_name: str = Field(min_length=1, max_length=200)
    category: Literal["breathing", "physical", "mindfulness", "social", "creative", "other"]
    helpful: bool = True


@tool(
    "log_coping_activity",
    "Log that the user used a coping activity, and whether it helped.",
    kind="write",
    routes=ACTION,
    args=CopingArgs,
    parameters=params(
        {
            "activity_name": {"type": "string", "description": "What they did"},
            "category": {
                "type": "string",
                "enum": ["breathing", "physical", "mindfulness", "social", "creative", "other"],
            },
            "helpful": {"type": "boolean", "description": "Whether it helped"},
        },
        ["activity_name", "category"],
    ),
)
async def log_coping_activity(ctx: ToolContext, args: CopingArgs) -> dict[str, Any]:
    activity = await recovery_service.log_coping_activity(
        ctx.db,
        ctx.user_id,
        activity_name=args.activity_name,
        category=args.category,
        helpful=args.helpful,
    )
    return {"logged": True, "activity": activity.activity_name, "times_used": activity.times_used}


# --- the daily reminder (#286) ---------------------------------------------------

# The app has one reminder: the daily check-in, at a time the member picks
# (`notification_preferences.daily_reminder_time`, sent by the cron job in their
# timezone). The coach turns it on at the time they said, after a yes.

_HHMM = r"^(?:[01]?\d|2[0-3]):[0-5]\d$"
_DAILY_WORDS = re.compile(
    r"check.?in|daily|every ?(?:day|morning|evening|night)|mood|"
    r"daftar masuk|harian|setiap hari|சரிபார்ப்பு|தினமும்|தினசரி",
    re.IGNORECASE,
)
_ONLY_DAILY = (
    "The app has one reminder: the daily check-in. It can't remind the user about anything "
    "else, so say so plainly, and that the button under your reply opens Settings, under "
    "Reminders. Nothing has been saved."
)


def _hhmm(value: str) -> str:
    hour, minute = value.split(":")
    return f"{int(hour):02d}:{int(minute):02d}"


def time_said(value: str, texts: list[str]) -> bool:
    """Whether the user gave the time `value` (HH:MM, 24-hour) themselves: "20:00",
    "8:00 pm", "8pm", "8 malam", "pukul 8". A bare hour has to say am or pm
    the same way as `value`, or come with "o'clock", "pukul", "jam" or "மணி"."""
    hour, minute = (int(part) for part in value.split(":"))
    twelve = hour % 12 or 12
    side = (
        r"am|a\.m\.?|pagi|morning|காலை"
        if hour < 12
        else r"pm|p\.m\.?|petang|malam|tengah hari|evening|night|tonight|மாலை|இரவு"
    )
    numbers = {f"{hour}", f"{hour:02d}", f"{twelve}"}
    clocks = "|".join(
        rf"(?<!\d){n}[:.]{minute:02d}(?!\d)" for n in sorted({f"{hour}", f"{hour:02d}"})
    )
    patterns = [clocks, rf"(?<!\d){twelve}[:.]{minute:02d}\s*(?:{side})"]
    if minute == 0:
        bare = "|".join(sorted(numbers))
        patterns += [
            rf"(?<!\d){twelve}\s*(?:{side})\b",
            rf"(?<!\d)(?:{bare})\s*(?:o'?clock|மணி)",
            rf"(?:pukul|jam)\s*(?:{bare})(?!\d)",
        ]
    found = re.compile("|".join(f"(?:{p})" for p in patterns), re.IGNORECASE)
    return any(found.search(text) for text in texts)


class ReminderArgs(Args):
    time: str | None = Field(default=None, pattern=_HHMM)
    title: str | None = Field(default=None, max_length=200)


@tool(
    "schedule_reminder",
    "Turn on the user's daily check-in reminder at the time they asked for. It's the only "
    "reminder the app has. time is HH:MM, 24-hour (8pm is 20:00); leave it out if they "
    "didn't say one. title is what they want reminding about, in their words.",
    kind="write",
    routes=ACTION,
    args=ReminderArgs,
    parameters=params(
        {
            "time": {"type": "string", "description": "HH:MM, 24-hour, only if the user said"},
            "title": {"type": "string", "description": "What to be reminded of"},
        }
    ),
)
async def schedule_reminder(ctx: ToolContext, args: ReminderArgs) -> dict[str, Any]:
    latest = ctx.user_texts[-1] if ctx.user_texts else ""
    if args.title and not (_DAILY_WORDS.search(args.title) or _DAILY_WORDS.search(latest)):
        return {"saved": False, "page": "reminders", "note": _ONLY_DAILY}
    prefs = await _reminder_settings(ctx)
    current = prefs.get("daily_reminder_time") or "09:00"
    if args.time is None:
        at = current
    elif time_said(args.time, ctx.user_texts):
        at = _hhmm(args.time)
    else:
        return _refused(
            "The user hasn't said what time they want the reminder. Ask them, and don't "
            "present it as set."
        )
    if prefs.get("daily_reminder", True) and _hhmm(current) == at:
        return {
            "saved": False,
            "page": "reminders",
            "note": f"The daily check-in reminder is already on at {at}. Nothing has changed.",
        }
    action = {"tool": "schedule_reminder", "args": {"time": at}, "target_title": at}
    return await _hold(ctx, action, at, f"turn on the daily check-in reminder at {at}")


async def _reminder_settings(ctx: ToolContext) -> dict[str, Any]:
    prefs = await ctx.db.scalar(
        select(Profile.notification_preferences).where(Profile.id == ctx.user_id)
    )
    return prefs if isinstance(prefs, dict) else {}


async def _save_reminder(ctx: ToolContext, at: str) -> dict[str, Any]:
    profile = await ctx.db.get(Profile, ctx.user_id)
    if profile is None:
        return {"created": False, "note": "The profile couldn't be found."}
    prefs = profile.notification_preferences
    # A new dict, so SQLAlchemy sees the JSONB change.
    profile.notification_preferences = {
        **(prefs if isinstance(prefs, dict) else {}),
        "daily_reminder": True,
        "daily_reminder_time": at,
    }
    await ctx.db.flush()
    return {"saved": True}


# --- confirming --------------------------------------------------------------


def _describe(changes: dict[str, Any]) -> str:
    return ", ".join(f'{k.replace("_", " ")} "{clip(str(v), 120)}"' for k, v in changes.items())


def _confirm_note(what: str) -> dict[str, Any]:
    return {
        "needs_confirmation": True,
        "note": (
            f"Nothing has been changed yet. End your reply by asking the user, in their "
            f"language, whether you should {what}, and to reply yes to confirm. The app "
            "carries it out only when they reply yes in this chat; it shows no prompt of its own."
        ),
    }


async def apply_pending(ctx: ToolContext, pending: dict[str, Any]) -> dict[str, Any]:
    """Runs a confirmed pending action, checking again that the item exists
    and is the user's. Returns what happened, for the reply."""
    tool_name = pending.get("tool")
    if tool_name in confirm.CREATING_TOOLS:
        return await _apply_create(ctx, str(tool_name), pending.get("args") or {})
    try:
        target = uuid.UUID(str(pending.get("target_id")))
    except ValueError:
        return {"done": False, "note": "That item couldn't be found."}
    title = pending.get("target_title") or ""
    changes = pending.get("changes") or {}

    if tool_name in ("delete_goal", "update_goal"):
        goal = await goal_service.own_goal(ctx.db, ctx.user_id, target)
        if goal is None:
            return {"done": False, "note": f'The goal "{title}" no longer exists.'}
        if tool_name == "delete_goal":
            await goal_service.delete_goal(ctx.db, goal)
            return {"done": True, "note": f'Deleted the goal "{title}".'}
        await _apply_goal_changes(ctx, goal, changes)
        return {"done": True, "note": f'Changed the goal "{title}": {_describe(changes)}.'}

    if tool_name in ("delete_journal_entry", "edit_journal_entry"):
        entry = await journal_service.own_entry(ctx.db, ctx.user_id, target)
        if entry is None:
            return {"done": False, "note": f'The journal entry "{title}" no longer exists.'}
        if tool_name == "delete_journal_entry":
            await journal_service.delete_journal_entry(ctx.db, entry)
            return {"done": True, "note": f'Deleted the journal entry "{title}".'}
        await _apply_entry_changes(ctx, entry, changes)
        return {"done": True, "note": f'Changed the journal entry "{title}".'}

    return {"done": False, "note": "That action isn't available."}


TOOLS = [
    create_goal,
    create_check_in,
    create_journal_entry,
    complete_goal,
    log_coping_activity,
    edit_journal_entry,
    delete_journal_entry,
    update_goal,
    delete_goal,
    schedule_reminder,
]

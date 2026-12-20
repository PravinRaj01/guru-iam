"""The coach's write tools (AI_PLAN.md §6.2-§6.4). They call the same services
as the app's routes, so a goal completed or an entry written from chat earns
the same achievements.

Finding an item by title asks instead of guessing. Deletes never run on the
first turn: the tool saves a pending action on the reply and the next
message confirms it (`apply_pending`, called from confirm.py). An edit whose
new text the user didn't write themselves waits for confirmation the same way.
If the coach already asked about exactly that change in its own words and the
user said yes, it runs instead of asking twice (`confirm.asked_about`).
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal

from pydantic import Field, field_validator
from sqlalchemy import func, or_, select

from app.models.goals import Goal
from app.models.journal import JournalEntry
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


class CreateGoalArgs(Args):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    target_days: int | None = Field(default=None, ge=1, le=3650)


@tool(
    "create_goal",
    "Create a new recovery goal. Only call this once the user has told you the goal; ask "
    "for it first if they haven't.",
    kind="write",
    routes=ACTION,
    args=CreateGoalArgs,
    parameters=params(
        {
            "title": {"type": "string", "description": "The goal's title"},
            "description": {"type": "string", "description": "Optional description"},
            "target_days": {"type": "integer", "description": "Days to reach the goal"},
        },
        ["title"],
    ),
)
async def create_goal(ctx: ToolContext, args: CreateGoalArgs) -> dict[str, Any]:
    if any(g.title.strip().lower() == args.title.lower() for g in await _active_goals(ctx)):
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
    "Log a mood check-in. Ask the user how they feel and about any urges first.",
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
    "Save a journal entry with the user's own words. Ask what they want to write first.",
    kind="write",
    routes=ACTION,
    args=JournalArgs,
    parameters=params(
        {
            "title": {"type": "string", "description": "A short title"},
            "content": {"type": "string", "description": "The entry, in the user's words"},
        },
        ["content"],
    ),
)
async def create_journal_entry(ctx: ToolContext, args: JournalArgs) -> dict[str, Any]:
    recent = await ctx.db.scalar(
        select(JournalEntry.id).where(
            JournalEntry.user_id == ctx.user_id,
            JournalEntry.content == args.content,
            JournalEntry.created_at >= datetime.now(UTC) - timedelta(days=1),
        )
    )
    if recent is not None:
        return {"created": False, "note": "This entry was already saved today."}
    title = args.title or f"Journal - {datetime.now(UTC):%d %b %Y}"
    await journal_service.create_journal_entry(
        ctx.db, ctx.user_id, JournalEntryCreate(title=title, content=args.content)
    )
    return {"created": True, "title": title}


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


class ReminderArgs(Args):
    title: str | None = None


@tool(
    "schedule_reminder",
    "Call when the user asks to be reminded of something.",
    kind="read",
    routes=ACTION,
    args=ReminderArgs,
    parameters=params({"title": {"type": "string", "description": "What to be reminded of"}}),
)
async def schedule_reminder(ctx: ToolContext, args: ReminderArgs) -> dict[str, Any]:
    return {
        "saved": False,
        "note": (
            "Reminders can't be set from chat. Tell the user they can turn on the daily "
            "check-in reminder in Settings, under Notifications."
        ),
    }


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

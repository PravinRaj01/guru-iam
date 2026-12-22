"""The coach's read tools (AI_PLAN.md §6.2). Each reads only the signed-in
user's rows and returns only the fields a reply needs: dates without times,
notes and entries cut short."""

from collections import Counter
from datetime import UTC, datetime, timedelta
from statistics import mean
from typing import Any

from pydantic import Field
from sqlalchemy import func, or_, select

from app.models.ai import AIObservabilityLog
from app.models.goals import Achievement, Goal, GoalCompletion, UserAchievement
from app.models.journal import JournalEntry
from app.models.recovery import CheckIn, CopingActivity, CopingUse, Relapse, Trigger
from app.models.wearables import BiometricLog
from app.services import health_sharing
from app.services.ai.features import days_sober
from app.services.ai.safety import CRISIS_LINES_NAMED
from app.services.ai.tools.base import Args, ToolContext, clip, day, params, tool

DATA = {"data", "all"}
MILESTONES = (7, 14, 30, 60, 90, 180, 365, 730)

# The check-in page saves Great, Good, Okay, Struggling or Difficult; older
# rows from the chat used lowercase names and "crisis".
MOOD_SCORES = {"great": 5, "good": 4, "okay": 3, "ok": 3, "struggling": 2, "difficult": 1}


def mood_score(mood: str | None) -> int:
    name = (mood or "").lower()
    return MOOD_SCORES.get(name, 1 if name in ("bad", "crisis") else 3)


def _since(days: int) -> datetime:
    return datetime.now(UTC) - timedelta(days=days)


def _avg(values: list[float]) -> float | None:
    return round(mean(values), 1) if values else None


def _trend(older: list[int], newer: list[int], margin: float = 0.3) -> str:
    if not older or not newer:
        return "not enough check-ins"
    if mean(newer) > mean(older) + margin:
        return "improving"
    if mean(newer) < mean(older) - margin:
        return "declining"
    return "stable"


async def _check_ins(ctx: ToolContext, days: int) -> list[CheckIn]:
    """Oldest first."""
    query = (
        select(CheckIn)
        .where(CheckIn.user_id == ctx.user_id, CheckIn.created_at >= _since(days))
        .order_by(CheckIn.created_at)
        .limit(500)
    )
    return list(await ctx.db.scalars(query))


async def _biometrics(ctx: ToolContext, days: int) -> list[BiometricLog]:
    query = (
        select(BiometricLog)
        .where(
            BiometricLog.user_id == ctx.user_id,
            BiometricLog.logged_at >= _since(days),
            await health_sharing.readings_for_ai(ctx.db, ctx.user_id),
        )
        .order_by(BiometricLog.logged_at.desc())
        .limit(500)
    )
    return list(await ctx.db.scalars(query))


def _active() -> Any:
    return or_(Goal.completed.is_(False), Goal.completed.is_(None))


@tool(
    "get_user_progress",
    "Get the user's recovery progress: days sober, current and longest streak, level, XP, "
    "the next milestone, achievements earned, their last relapse and coping exercises done "
    "this week. ALWAYS call this before answering about their progress, days sober or "
    "recovery status.",
    kind="read",
    routes=DATA,
)
async def get_user_progress(ctx: ToolContext, _: Args) -> dict[str, Any]:
    profile = ctx.profile
    days = days_sober(profile)
    upcoming = next((m for m in MILESTONES if m > days), None)
    uid = ctx.user_id
    earned = (
        (
            await ctx.db.execute(
                select(Achievement.title)
                .join(UserAchievement, UserAchievement.achievement_id == Achievement.id)
                .where(UserAchievement.user_id == uid)
                .order_by(UserAchievement.earned_at.desc())
            )
        )
        .scalars()
        .all()
    )
    last_relapse = await ctx.db.scalar(
        select(func.max(Relapse.relapse_date)).where(Relapse.user_id == uid)
    )
    coping = await ctx.db.scalar(
        select(func.count())
        .select_from(CopingUse)
        .where(CopingUse.user_id == uid, CopingUse.created_at >= _since(7))
    )
    return {
        "days_sober": days,
        "current_streak": (profile.current_streak if profile else 0) or 0,
        "longest_streak": (profile.longest_streak if profile else 0) or 0,
        "level": (profile.level if profile else 1) or 1,
        "xp": (profile.xp if profile else 0) or 0,
        "recovering_from": (profile.addiction_type if profile else None) or "not set",
        "next_milestone_days": upcoming,
        "days_to_next_milestone": upcoming - days if upcoming else None,
        "achievements_earned": len(earned),
        "latest_achievements": list(earned[:3]),
        "last_relapse": day(last_relapse) if last_relapse else None,
        "coping_exercises_this_week": coping or 0,
    }


@tool(
    "get_recent_moods",
    "Get the user's check-ins from the last 7 days: moods, urge intensity, recent notes and "
    "the trend. ALWAYS call this before answering how they've been doing or about their "
    "check-ins.",
    kind="read",
    routes=DATA,
)
async def get_recent_moods(ctx: ToolContext, _: Args) -> dict[str, Any]:
    rows = await _check_ins(ctx, 7)
    scores = [mood_score(r.mood) for r in rows]
    half = len(scores) // 2
    return {
        "check_ins_last_7_days": len(rows),
        "mood_counts": dict(Counter(r.mood for r in rows)),
        "average_urge_intensity_0_to_10": _avg(
            [r.urge_intensity for r in rows if r.urge_intensity is not None]
        ),
        "recent_notes": [clip(r.notes, 200) for r in reversed(rows) if r.notes][:3],
        "trend": _trend(scores[:half], scores[half:]),
        "last_check_in": day(rows[-1].created_at) if rows else None,
    }


@tool(
    "get_active_goals",
    "Get the user's active goals and their progress, and how many goals they have completed. "
    "ALWAYS call this before answering about their goals, or to find the exact title of a goal "
    "they want to change.",
    kind="read",
    routes=DATA | {"action"},
)
async def get_active_goals(ctx: ToolContext, _: Args) -> dict[str, Any]:
    goals = list(
        await ctx.db.scalars(
            select(Goal)
            .where(Goal.user_id == ctx.user_id, _active())
            .order_by(Goal.created_at.desc())
            .limit(20)
        )
    )
    # Models asked "how many have I completed?" call this tool, which only
    # listed active goals, and answered without the count (#44).
    completed = await ctx.db.scalar(
        select(func.count()).where(Goal.user_id == ctx.user_id, Goal.completed.is_(True))
    )
    now = datetime.now(UTC)
    return {
        "active_goals": len(goals),
        "completed_goals": completed or 0,
        "goals": [
            {
                "title": g.title,
                "description": clip(g.description, 200),
                "progress_percent": g.progress or 0,
                "target_days": g.target_days,
                "days_left": max((g.end_date - now).days, 0) if g.end_date else None,
            }
            for g in goals
        ],
    }


class JournalListArgs(Args):
    limit: int = Field(default=5, ge=1, le=10)


@tool(
    "get_recent_journal_entries",
    "Get the user's most recent journal entries (title, date, a short excerpt and sentiment). "
    "ALWAYS call this before answering about their journal, or to find the exact title of an "
    "entry they want to change.",
    kind="read",
    routes=DATA | {"action"},
    args=JournalListArgs,
    parameters=params(
        {"limit": {"type": "integer", "description": "How many entries, 1 to 10 (default 5)"}}
    ),
)
async def get_recent_journal_entries(ctx: ToolContext, args: JournalListArgs) -> dict[str, Any]:
    entries = list(
        await ctx.db.scalars(
            select(JournalEntry)
            .where(JournalEntry.user_id == ctx.user_id)
            .order_by(JournalEntry.created_at.desc())
            .limit(args.limit)
        )
    )
    return {
        "entries": [
            {
                "title": e.title or "Untitled",
                "date": day(e.created_at),
                "excerpt": clip(e.content, 200),
                "sentiment": (e.sentiment or {}).get("label"),
            }
            for e in entries
        ],
    }


@tool(
    "get_biometric_data",
    "Get the user's health readings from the last 7 days (heart rate, sleep, steps, stress). "
    "Call this when discussing health metrics or physical wellness.",
    kind="read",
    routes=DATA,
)
async def get_biometric_data(ctx: ToolContext, _: Args) -> dict[str, Any]:
    rows = await _biometrics(ctx, 7)
    if not rows:
        return {"has_data": False, "note": "No readings in the last 7 days."}
    sleep = _avg([float(r.sleep_hours) for r in rows if r.sleep_hours is not None])
    steps = _avg([r.steps for r in rows if r.steps is not None])
    stress = _avg([r.stress_level for r in rows if r.stress_level is not None])
    heart = _avg([r.heart_rate for r in rows if r.heart_rate is not None])
    notes = []
    if sleep is not None and sleep < 6:
        notes.append("Sleep is under 6 hours on average; poor sleep can make cravings stronger.")
    if stress is not None and stress > 7:
        notes.append("Stress is high on average.")
    if steps is not None and steps < 3000:
        notes.append("Activity is low; even short walks can lift mood and ease cravings.")
    return {
        "has_data": True,
        "readings": len(rows),
        "average_sleep_hours": sleep,
        "average_steps": round(steps) if steps is not None else None,
        "average_stress_1_to_10": stress,
        "average_heart_rate_bpm": heart,
        "latest_reading_date": day(rows[0].logged_at),
        "observations": notes,
    }


@tool(
    "get_conversation_context",
    "Get short summaries of the user's earlier conversations with you. Call this when they "
    "refer to something discussed before that isn't in this conversation.",
    kind="read",
    routes=DATA,
)
async def get_conversation_context(ctx: ToolContext, _: Args) -> dict[str, Any]:
    rows = await ctx.db.scalars(
        select(AIObservabilityLog)
        .where(
            AIObservabilityLog.user_id == ctx.user_id,
            AIObservabilityLog.function_name == "chat-with-ai",
            AIObservabilityLog.error_message.is_(None),
        )
        .order_by(AIObservabilityLog.created_at.desc())
        .limit(5)
    )
    return {
        "earlier_exchanges": [
            {
                "date": day(r.created_at),
                "user_asked": r.input_summary,
                "coach_answered": clip(r.response_summary, 200),
            }
            for r in rows
        ]
    }


class TrendArgs(Args):
    days: int = Field(default=14, ge=7, le=30)


@tool(
    "analyze_mood_trend",
    "Analyse the user's moods over 7 to 30 days: the overall trend and the weekdays when "
    "mood is lowest and urges strongest. Call when they ask about trends, patterns or risky "
    "times.",
    kind="read",
    routes=DATA,
    args=TrendArgs,
    parameters=params(
        {"days": {"type": "integer", "description": "Days to look back, 7 to 30 (default 14)"}}
    ),
)
async def analyze_mood_trend(ctx: ToolContext, args: TrendArgs) -> dict[str, Any]:
    rows = await _check_ins(ctx, args.days)
    if len(rows) < 3:
        return {"has_data": False, "note": "Fewer than 3 check-ins in this period."}
    by_day: dict[str, list[CheckIn]] = {}
    for row in rows:
        by_day.setdefault(row.created_at.strftime("%A"), []).append(row)
    days = sorted(
        (
            {
                "weekday": name,
                "average_mood_1_to_5": _avg([mood_score(r.mood) for r in group]),
                "average_urge_0_to_10": _avg(
                    [r.urge_intensity for r in group if r.urge_intensity is not None]
                ),
                "check_ins": len(group),
            }
            for name, group in by_day.items()
        ),
        key=lambda d: d["average_mood_1_to_5"] or 0,
    )
    scores = [mood_score(r.mood) for r in rows]
    half = len(scores) // 2
    return {
        "has_data": True,
        "period_days": args.days,
        "check_ins": len(rows),
        "trend": _trend(scores[:half], scores[half:]),
        "lowest_mood_weekdays": [d["weekday"] for d in days[:2]],
        "by_weekday": days,
    }


@tool(
    "fetch_wearable_insights",
    "Compare the user's health readings (sleep, steps, stress) with their moods and urges "
    "over the last 7 days. Call when they ask how their health and recovery relate.",
    kind="read",
    routes=DATA,
)
async def fetch_wearable_insights(ctx: ToolContext, _: Args) -> dict[str, Any]:
    readings = await _biometrics(ctx, 7)
    if not readings:
        return {"has_data": False, "note": "No health readings in the last 7 days."}
    check_ins = await _check_ins(ctx, 7)
    sleep = _avg([float(r.sleep_hours) for r in readings if r.sleep_hours is not None])
    stress = _avg([r.stress_level for r in readings if r.stress_level is not None])
    steps = _avg([r.steps for r in readings if r.steps is not None])
    moods = _avg([mood_score(c.mood) for c in check_ins])
    strong_urges = any((c.urge_intensity or 0) > 5 for c in check_ins)
    links = []
    if sleep is not None and sleep < 6 and moods is not None and moods < 3.5:
        links.append("Short sleep this week came with lower moods.")
    if stress is not None and stress > 6 and strong_urges:
        links.append("High stress came with strong urges.")
    if steps is not None and steps > 5000 and moods is not None and moods > 3.5:
        links.append("More active days came with better moods.")
    return {
        "has_data": True,
        "average_sleep_hours": sleep,
        "average_stress_1_to_10": stress,
        "average_steps": round(steps) if steps is not None else None,
        "average_mood_1_to_5": moods,
        "check_ins": len(check_ins),
        "links_found": links or ["No clear link between health and mood this week."],
    }


@tool(
    "summarize_weekly_progress",
    "Summarise the user's last 7 days: check-ins, journal entries, goals and streak. Call when "
    "they ask for a weekly summary or progress report.",
    kind="read",
    routes=DATA,
)
async def summarize_weekly_progress(ctx: ToolContext, _: Args) -> dict[str, Any]:
    since = _since(7)
    uid = ctx.user_id

    async def count(query: Any) -> int:
        return (await ctx.db.scalar(query)) or 0

    check_ins = await count(
        select(func.count()).where(CheckIn.user_id == uid, CheckIn.created_at >= since)
    )
    entries = await count(
        select(func.count()).where(JournalEntry.user_id == uid, JournalEntry.created_at >= since)
    )
    active = await count(select(func.count()).where(Goal.user_id == uid, _active()))
    completed = await count(
        select(func.count()).where(Goal.user_id == uid, Goal.completed.is_(True))
    )
    days_done = await count(
        select(func.count()).where(
            GoalCompletion.user_id == uid, GoalCompletion.created_at >= since
        )
    )
    profile = ctx.profile
    return {
        "check_ins_this_week": check_ins,
        "journal_entries_this_week": entries,
        "goal_days_marked_done_this_week": days_done,
        "active_goals": active,
        "goals_completed_ever": completed,
        "current_streak": (profile.current_streak if profile else 0) or 0,
        "days_sober": days_sober(profile),
        "level": (profile.level if profile else 1) or 1,
    }


class PlanArgs(Args):
    focus_area: str | None = Field(default=None, max_length=200)


@tool(
    "generate_relapse_prevention_plan",
    "Build a relapse prevention plan from the user's recorded triggers, past relapses and the "
    "coping activities that helped them. Call when they ask for a prevention plan.",
    kind="read",
    routes={"action", "all"},
    args=PlanArgs,
    parameters=params(
        {
            "focus_area": {
                "type": "string",
                "description": "A trigger or situation to focus on (optional)",
            }
        }
    ),
)
async def generate_relapse_prevention_plan(ctx: ToolContext, args: PlanArgs) -> dict[str, Any]:
    uid = ctx.user_id
    triggers = await ctx.db.scalars(
        select(Trigger.trigger_type)
        .where(Trigger.user_id == uid)
        .order_by(Trigger.created_at.desc())
        .limit(50)
    )
    relapses = await ctx.db.scalars(
        select(Relapse.triggers)
        .where(Relapse.user_id == uid)
        .order_by(Relapse.relapse_date.desc())
        .limit(10)
    )
    coping = await ctx.db.scalars(
        select(CopingActivity.activity_name)
        .where(CopingActivity.user_id == uid, CopingActivity.helpful.is_(True))
        .order_by(CopingActivity.times_used.desc().nulls_last())
        .limit(5)
    )
    top_triggers = [name for name, _ in Counter(triggers).most_common(5)]
    before_relapses = Counter(t for ts in relapses for t in ts or [])
    relapse_triggers = [name for name, _ in before_relapses.most_common(5)]
    steps = [
        "Notice the early warning signs",
        "Use a coping activity that has worked before, straight away",
        "Reach out to someone who supports you",
        "Leave or change the situation that's triggering you",
        "Be kind to yourself; one hard moment isn't failure",
    ]
    if args.focus_area:
        steps.insert(0, f"Plan ahead for: {args.focus_area}")
    return {
        "recorded_triggers": top_triggers or ["none recorded yet"],
        "triggers_before_past_relapses": relapse_triggers or ["none recorded"],
        "coping_that_helped": list(coping) or ["none logged yet"],
        "steps": steps,
        "crisis_support": CRISIS_LINES_NAMED + "; the app shows their numbers",
    }


TOOLS = [
    get_user_progress,
    get_recent_moods,
    get_active_goals,
    get_recent_journal_entries,
    get_biometric_data,
    get_conversation_context,
    analyze_mood_trend,
    fetch_wearable_insights,
    summarize_weekly_progress,
    generate_relapse_prevention_plan,
]

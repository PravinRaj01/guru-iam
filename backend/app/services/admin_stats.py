"""Aggregates for the admin screens (#27). The old screens fetched rows from
Supabase and counted in the browser, the AI ones over the latest 1,000 log
rows only. These count every row in SQL and send totals, so no user's rows
leave the server."""

from datetime import UTC, datetime, timedelta, tzinfo

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ai import AIObservabilityLog
from app.models.goals import Goal, UserAchievement
from app.models.journal import JournalEntry
from app.models.profile import Profile
from app.models.recovery import CheckIn
from app.schemas.admin import (
    AIStats,
    InterventionStats,
    LevelCount,
    RecentError,
    StreakBucket,
    UsageStats,
    UserStats,
)

# (label, lowest, highest) in days, as the User Stats chart has always shown them
STREAK_BUCKETS: tuple[tuple[str, int, int | None], ...] = (
    ("0-7", 0, 7),
    ("8-30", 8, 30),
    ("31-90", 31, 90),
    ("90+", 91, None),
)
LEVELS_SHOWN = 10

# Each element of tools_called, as a name. The coach stores names; older rows
# may hold objects, which count by their "name" (or "tool").
_TOOL_USAGE = text(
    """
    SELECT name, count(*) AS uses
    FROM (
        SELECT CASE jsonb_typeof(tool)
                   WHEN 'string' THEN tool #>> '{}'
                   WHEN 'object' THEN coalesce(tool ->> 'name', tool ->> 'tool')
               END AS name
        FROM ai_observability_logs, jsonb_array_elements(tools_called) AS tool
        WHERE jsonb_typeof(tools_called) = 'array'
    ) AS tools
    WHERE name IS NOT NULL AND name <> ''
    GROUP BY name
    ORDER BY uses DESC, name
    """
)


async def _count(db: AsyncSession, model: type) -> int:
    return await db.scalar(select(func.count()).select_from(model)) or 0


async def usage(db: AsyncSession) -> UsageStats:
    return UsageStats(
        total_users=await _count(db, Profile),
        total_check_ins=await _count(db, CheckIn),
        total_goals=await _count(db, Goal),
        total_journals=await _count(db, JournalEntry),
        total_ai_calls=await _count(db, AIObservabilityLog),
    )


async def ai(db: AsyncSession, zone: tzinfo, now: datetime | None = None) -> AIStats:
    now = now or datetime.now(UTC)
    local = now.astimezone(zone)
    today = local.replace(hour=0, minute=0, second=0, microsecond=0)
    week = now - timedelta(days=7)
    log = AIObservabilityLog
    row = (
        await db.execute(
            select(
                func.count(),
                func.avg(log.response_time_ms),
                func.count(log.error_message),
                func.count().filter(log.created_at >= today),
                func.count().filter(log.created_at >= week),
            )
        )
    ).one()
    total, avg_ms, errors, calls_today, calls_week = row
    tools = (await db.execute(_TOOL_USAGE)).all()
    return AIStats(
        total_calls=total,
        avg_response_ms=round(avg_ms or 0),
        error_rate=round(errors / total * 100, 2) if total else 0.0,
        calls_today=calls_today,
        calls_this_week=calls_week,
        tool_usage={name: uses for name, uses in tools},
    )


async def interventions(db: AsyncSession) -> InterventionStats:
    kind = func.coalesce(AIObservabilityLog.intervention_type, "unknown")
    rows = (
        await db.execute(
            select(kind, func.count())
            .where(AIObservabilityLog.intervention_triggered.is_(True))
            .group_by(kind)
            .order_by(func.count().desc(), kind)
        )
    ).all()
    by_type = {name: n for name, n in rows}
    return InterventionStats(total=sum(by_type.values()), by_type=by_type)


async def recent_errors(db: AsyncSession, limit: int) -> list[RecentError]:
    log = AIObservabilityLog
    rows = await db.execute(
        select(log.function_name, log.error_message, log.created_at)
        .where(log.error_message.is_not(None))
        .order_by(log.created_at.desc())
        .limit(limit)
    )
    return [RecentError(function_name=f, error_message=e, created_at=c) for f, e, c in rows.all()]


async def users(db: AsyncSession) -> UserStats:
    streak = func.coalesce(Profile.current_streak, 0)
    level = func.coalesce(Profile.level, 1)
    total, avg_streak, max_streak, avg_level, *buckets = (
        await db.execute(
            select(
                func.count(),
                func.avg(streak),
                func.max(streak),
                func.avg(level),
                *(
                    func.count().filter(
                        streak >= low if high is None else streak.between(low, high)
                    )
                    for _, low, high in STREAK_BUCKETS
                ),
            )
        )
    ).one()
    levels = (
        await db.execute(
            select(level, func.count()).group_by(level).order_by(level).limit(LEVELS_SHOWN)
        )
    ).all()
    return UserStats(
        total_users=total,
        avg_streak=round(avg_streak or 0),
        max_streak=max_streak or 0,
        avg_level=round(float(avg_level), 1) if avg_level is not None else 1.0,
        total_check_ins=await _count(db, CheckIn),
        total_achievements=await _count(db, UserAchievement),
        level_distribution=[LevelCount(level=lv, count=n) for lv, n in levels],
        streak_distribution=[
            StreakBucket(label=label, min=low, max=high, count=n)
            for (label, low, high), n in zip(STREAK_BUCKETS, buckets, strict=True)
        ],
    )

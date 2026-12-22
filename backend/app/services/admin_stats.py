"""Aggregates for the admin screens (#27). The old screens fetched rows from
Supabase and counted in the browser, the AI ones over the latest 1,000 log
rows only. These count every row in SQL and send totals, so no user's rows
leave the server."""

from datetime import UTC, datetime, timedelta, tzinfo

from sqlalchemy import Integer, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ai import AIIntervention, AIObservabilityLog
from app.models.goals import Goal, UserAchievement
from app.models.journal import JournalEntry
from app.models.profile import Profile
from app.models.recovery import CheckIn
from app.schemas.admin import (
    AIAnalytics,
    AIStats,
    DayCount,
    HourCount,
    InterventionsReport,
    InterventionStats,
    LevelCount,
    ModelUse,
    NamedCount,
    RecentError,
    RecentIntervention,
    RiskBucket,
    StreakBucket,
    UsageStats,
    UserStats,
)
from app.services.ai.proactive import THRESHOLD, URGENT_SCORE

# (label, lowest, highest) in days, as the User Stats chart has always shown them
STREAK_BUCKETS: tuple[tuple[str, int, int | None], ...] = (
    ("0-7", 0, 7),
    ("8-30", 8, 30),
    ("31-90", 31, 90),
    ("90+", 91, None),
)
LEVELS_SHOWN = 10
# Risk scores run from 0 to 1 (proactive.py). An intervention is saved from
# THRESHOLD up, or below it when one serious signal is enough on its own. High
# starts at URGENT_SCORE, the coach's own line for urgent risk. Each band is
# (label, from, below), so a score on a boundary counts in the band above it.
RISK_BUCKETS: tuple[tuple[str, float | None, float | None], ...] = (
    (f"Low (below {THRESHOLD:.2f})", None, THRESHOLD),
    (f"Medium ({THRESHOLD:.2f} to {URGENT_SCORE - 0.01:.2f})", THRESHOLD, URGENT_SCORE),
    (f"High ({URGENT_SCORE:.2f} and up)", URGENT_SCORE, None),
)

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
          AND (CAST(:since AS timestamptz) IS NULL OR created_at > :since)
    ) AS tools
    WHERE name IS NOT NULL AND name <> ''
    GROUP BY name
    ORDER BY uses DESC, name
    LIMIT :limit
    """
)  # a NULL limit is no limit; a NULL since is every row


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
    tools = (await db.execute(_TOOL_USAGE, {"limit": None, "since": None})).all()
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
    """Technical columns only: the error is the provider's status and code
    (llm_gateway._http_detail), never a response body or the user."""
    log = AIObservabilityLog
    rows = await db.execute(
        select(
            log.id,
            log.function_name,
            log.error_message,
            log.model_used,
            log.response_time_ms,
            log.created_at,
        )
        .where(log.error_message.is_not(None))
        .order_by(log.created_at.desc())
        .limit(limit)
    )
    return [RecentError.model_validate(r, from_attributes=True) for r in rows.all()]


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


async def ai_analytics(
    db: AsyncSession, now: datetime | None = None, days: int | None = None
) -> AIAnalytics:
    """The AI Analytics screen. Percentiles skip calls with no recorded time,
    as the old screen did. `days` limits the totals and breakdowns to the
    last so many days (every call when None); the hourly and 12-hour figures
    always cover the last 24 hours."""
    now = now or datetime.now(UTC)
    log = AIObservabilityLog
    since = now - timedelta(days=days) if days else None
    in_range = [log.created_at > since] if since else []
    timed = log.response_time_ms > 0
    day_ago, half_ago, hour_ago = (now - timedelta(hours=h) for h in (24, 12, 1))
    row = (
        await db.execute(
            select(
                func.count(),
                func.avg(log.response_time_ms).filter(timed),
                *(
                    func.percentile_disc(p).within_group(log.response_time_ms).filter(timed)
                    for p in (0.5, 0.95, 0.99)
                ),
                func.coalesce(func.sum(log.input_tokens), 0),
                func.coalesce(func.sum(log.output_tokens), 0),
            ).where(*in_range)
        )
    ).one()
    total, avg_ms, p50, p95, p99, tokens_in, tokens_out = row
    # The recent figures over every row, whatever the range.
    last_hour, last_12h, prev_12h = (
        await db.execute(
            select(
                func.count().filter(log.created_at > hour_ago, log.created_at <= now),
                func.count().filter(log.created_at > half_ago, log.created_at <= now),
                func.count().filter(log.created_at > day_ago, log.created_at <= half_ago),
            )
        )
    ).one()

    # Whole hours before `now`: 0 is the last hour
    ago = func.floor(func.extract("epoch", now - log.created_at) / 3600).cast(Integer)
    hourly = dict(
        (
            await db.execute(
                select(ago, func.count())
                .where(log.created_at > day_ago, log.created_at <= now)
                .group_by(ago)
            )
        ).all()
    )
    calls_by_hour = [
        HourCount(start=now - timedelta(hours=h + 1), calls=hourly.get(h, 0))
        for h in range(23, -1, -1)
    ]

    function = func.coalesce(log.function_name, "unknown")
    functions = (
        await db.execute(
            select(function, func.count())
            .where(*in_range)
            .group_by(function)
            .order_by(func.count().desc(), function)
            .limit(5)
        )
    ).all()
    tools = (await db.execute(_TOOL_USAGE, {"limit": 8, "since": since})).all()

    model = func.coalesce(log.model_used, "unknown")
    models = (
        await db.execute(
            select(
                model,
                func.count(),
                func.avg(log.response_time_ms).filter(log.response_time_ms.is_not(None)),
                func.coalesce(func.sum(log.input_tokens), 0)
                + func.coalesce(func.sum(log.output_tokens), 0),
            )
            .where(*in_range)
            .group_by(model)
            .order_by(func.count().desc(), model)
        )
    ).all()

    return AIAnalytics(
        total_calls=total,
        avg_latency_ms=round(avg_ms or 0),
        p50_ms=p50 or 0,
        p95_ms=p95 or 0,
        p99_ms=p99 or 0,
        calls_by_hour=calls_by_hour,
        calls_last_hour=last_hour,
        calls_last_12h=last_12h,
        calls_previous_12h=prev_12h,
        functions=[NamedCount(name=n, count=c) for n, c in functions],
        tools=[NamedCount(name=n, count=c) for n, c in tools],
        models=[
            ModelUse(model=m, calls=c, avg_latency_ms=round(a or 0), tokens=t)
            for m, c, a, t in models
        ],
        input_tokens=tokens_in,
        output_tokens=tokens_out,
    )


async def interventions_report(
    db: AsyncSession, zone: tzinfo, now: datetime | None = None, days: int | None = None
) -> InterventionsReport:
    """The Interventions screen, over every intervention or, with `days`,
    the last so many days; per_day then has one entry a day (90 without).
    Risk counts only scores above 0, as the old screen's filter(Boolean) did."""
    now = now or datetime.now(UTC)
    iv = AIIntervention
    in_range = [iv.created_at > now - timedelta(days=days)] if days else []
    scored = iv.risk_score > 0

    def band(start: float | None, below: float | None):
        conds = [scored]
        if start is not None:
            conds.append(iv.risk_score >= start)
        if below is not None:
            conds.append(iv.risk_score < below)
        return func.count().filter(*conds)

    acked = iv.was_acknowledged.is_(True)
    minutes = func.extract("epoch", iv.acknowledged_at - iv.created_at) / 60
    row = (
        await db.execute(
            select(
                func.count(),
                func.count().filter(acked),
                func.count().filter(iv.was_helpful.is_(True)),
                func.count().filter(iv.was_helpful.is_(False)),
                func.count().filter(iv.was_helpful.is_(None)),
                func.avg(minutes).filter(acked, iv.acknowledged_at.is_not(None)),
                func.avg(iv.risk_score).filter(scored),
                *(band(start, below) for _, start, below in RISK_BUCKETS),
            ).where(*in_range)
        )
    ).one()
    total, acknowledged, helpful, not_helpful, no_feedback, avg_minutes, avg_risk, *bands = row

    today = now.astimezone(zone).date()
    span = days or 90
    first = today - timedelta(days=span - 1)
    local_day = func.date(func.timezone(str(zone), iv.created_at))
    daily = dict(
        (
            await db.execute(
                select(local_day, func.count())
                .where(local_day >= first, local_day <= today)
                .group_by(local_day)
            )
        ).all()
    )

    by_type = (
        await db.execute(
            select(iv.trigger_type, func.count())
            .where(*in_range)
            .group_by(iv.trigger_type)
            .order_by(func.count().desc(), iv.trigger_type)
        )
    ).all()
    action = func.coalesce(iv.action_taken, "no action")
    by_action = (
        await db.execute(
            select(action, func.count())
            .where(*in_range)
            .group_by(action)
            .order_by(func.count().desc(), action)
            .limit(6)
        )
    ).all()
    recent = (
        await db.execute(
            select(
                iv.id,
                iv.trigger_type,
                iv.risk_score,
                func.coalesce(iv.was_acknowledged, False).label("was_acknowledged"),
                iv.was_helpful,
                iv.action_taken,
                iv.created_at,
            )
            .where(*in_range)
            .order_by(iv.created_at.desc())
            .limit(20)
        )
    ).all()

    return InterventionsReport(
        total=total,
        acknowledged=acknowledged,
        helpful=helpful,
        not_helpful=not_helpful,
        no_feedback=no_feedback,
        avg_minutes_to_acknowledge=round(avg_minutes or 0),
        avg_risk_score=float(avg_risk or 0),
        risk_distribution=[
            RiskBucket(label=label, count=n)
            for (label, _, _), n in zip(RISK_BUCKETS, bands, strict=True)
        ],
        per_day=[
            DayCount(day=first + timedelta(days=d), count=daily.get(first + timedelta(days=d), 0))
            for d in range(span)
        ],
        by_type=[NamedCount(name=n, count=c) for n, c in by_type],
        by_action=[NamedCount(name=n, count=c) for n, c in by_action],
        recent=[RecentIntervention.model_validate(r, from_attributes=True) for r in recent],
    )

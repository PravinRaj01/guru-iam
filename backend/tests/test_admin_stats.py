"""The admin screens' totals (#27): admins only, and the counts move as rows
are added. The test database is shared by the whole suite, so these check
changes in the totals, not their values."""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.services import admin_stats
from tests.conftest import bearer, signup

API = "/api/v1/admin"
ROUTES = [
    "/stats/usage",
    "/stats/ai",
    "/stats/interventions",
    "/errors/recent",
    "/stats/users",
    "/push/users",
    "/ai/health",
    "/ai/analytics",
    "/interventions",
]


@pytest.fixture
async def db(engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    async with AsyncSession(engine, expire_on_commit=False) as session:
        yield session


async def _admin(client: httpx.AsyncClient, engine: AsyncEngine) -> dict:
    admin = await signup(client)
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO user_roles (user_id, role) VALUES (:id, 'admin')"),
            {"id": admin["user"]["id"]},
        )
    return admin


async def _log(engine: AsyncEngine, user: dict, **values) -> None:
    columns = {
        "id": uuid.uuid4(),
        "user_id": user["user"]["id"],
        "function_name": "chat-with-ai",
        **values,
    }
    names = ", ".join(columns)
    params = ", ".join(f"CAST(:{k} AS jsonb)" if k == "tools_called" else f":{k}" for k in columns)
    async with engine.begin() as conn:
        await conn.execute(
            text(f"INSERT INTO ai_observability_logs ({names}) VALUES ({params})"), columns
        )


async def _get(client: httpx.AsyncClient, admin: dict, path: str, **params) -> dict:
    response = await client.get(f"{API}{path}", headers=bearer(admin), params=params)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("path", ROUTES)
async def test_only_admins(client: httpx.AsyncClient, path: str) -> None:
    member = await signup(client)
    assert (await client.get(f"{API}{path}")).status_code == 401
    assert (await client.get(f"{API}{path}", headers=bearer(member))).status_code == 403


async def test_usage_counts_every_users_rows(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    admin = await _admin(client, engine)
    before = await _get(client, admin, "/stats/usage")
    member = await signup(client)
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO check_ins (id, user_id, mood) VALUES (:id, :uid, 'good')"),
            {"id": uuid.uuid4(), "uid": member["user"]["id"]},
        )
    await _log(engine, member)

    after = await _get(client, admin, "/stats/usage")
    assert after["total_users"] == before["total_users"] + 1
    assert after["total_check_ins"] == before["total_check_ins"] + 1
    assert after["total_ai_calls"] == before["total_ai_calls"] + 1
    assert after["total_goals"] == before["total_goals"]


async def test_ai_stats_count_tools_errors_and_today(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    admin = await _admin(client, engine)
    tool = f"tool_{uuid.uuid4().hex[:8]}"
    before = await _get(client, admin, "/stats/ai")
    now = datetime.now(UTC)
    await _log(engine, admin, tools_called=f'["{tool}", "{tool}"]', response_time_ms=100)
    # An older row holding an object, and one that isn't an array at all
    await _log(engine, admin, tools_called=f'[{{"name": "{tool}"}}]', error_message="boom")
    await _log(engine, admin, tools_called='{"not": "a list"}')
    await _log(engine, admin, created_at=now - timedelta(days=8))

    after = await _get(client, admin, "/stats/ai")
    assert after["total_calls"] == before["total_calls"] + 4
    assert after["tool_usage"][tool] == 3
    assert after["calls_this_week"] == before["calls_this_week"] + 3
    errors = round(after["error_rate"] * after["total_calls"] / 100)
    assert errors == round(before["error_rate"] * before["total_calls"] / 100) + 1


async def test_today_starts_at_the_admins_midnight(
    client: httpx.AsyncClient, engine: AsyncEngine, db: AsyncSession
) -> None:
    """At 07:00 in Kuala Lumpur (23:00 UTC the day before), a call made at
    15:00 UTC is today in UTC but yesterday for an admin in KL. The year is
    far ahead so no other test's rows fall in the window."""
    member = await signup(client)
    await _log(engine, member, created_at=datetime(2099, 1, 1, 15, 0, tzinfo=UTC))
    now = datetime(2099, 1, 1, 23, 0, tzinfo=UTC)

    assert (await admin_stats.ai(db, UTC, now=now)).calls_today == 1
    assert (await admin_stats.ai(db, ZoneInfo("Asia/Kuala_Lumpur"), now=now)).calls_today == 0


async def test_an_unknown_time_zone_is_refused(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    admin = await _admin(client, engine)
    response = await client.get(
        f"{API}/stats/ai", headers=bearer(admin), params={"tz": "Mars/Olympus"}
    )
    assert response.status_code == 422


async def test_interventions_by_type(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    admin = await _admin(client, engine)
    kind = f"kind_{uuid.uuid4().hex[:8]}"
    before = await _get(client, admin, "/stats/interventions")
    await _log(engine, admin, intervention_triggered=True, intervention_type=kind)
    await _log(engine, admin, intervention_triggered=True, intervention_type=kind)
    await _log(engine, admin, intervention_triggered=False, intervention_type=None)

    after = await _get(client, admin, "/stats/interventions")
    assert after["by_type"][kind] == 2
    assert after["total"] == before["total"] + 2


async def test_recent_errors_newest_first(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    admin = await _admin(client, engine)
    marker = uuid.uuid4().hex
    await _log(engine, admin, error_message=f"older {marker}", created_at=datetime.now(UTC))
    await _log(
        engine,
        admin,
        error_message=f"newer {marker}",
        created_at=datetime.now(UTC) + timedelta(seconds=1),
    )

    rows = await _get(client, admin, "/errors/recent", limit=2)
    assert [r["error_message"] for r in rows] == [f"newer {marker}", f"older {marker}"]
    assert set(rows[0]) == {
        "id",
        "function_name",
        "error_message",
        "model_used",
        "response_time_ms",
        "created_at",
    }  # no user id


async def test_user_stats_streaks_and_levels(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    admin = await _admin(client, engine)
    before = await _get(client, admin, "/stats/users")
    member = await signup(client)
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE profiles SET current_streak = 100000, level = 1 WHERE id = :id"),
            {"id": member["user"]["id"]},
        )
        expected = (
            await conn.execute(
                text("SELECT round(avg(coalesce(current_streak, 0))), count(*) FROM profiles")
            )
        ).one()

    after = await _get(client, admin, "/stats/users")
    assert after["total_users"] == before["total_users"] + 1 == expected[1]
    assert after["max_streak"] == 100000
    assert after["avg_streak"] == int(expected[0])
    buckets = {b["label"]: b["count"] for b in after["streak_distribution"]}
    old = {b["label"]: b["count"] for b in before["streak_distribution"]}
    assert buckets["90+"] == old["90+"] + 1
    assert [b["label"] for b in after["streak_distribution"]] == ["0-7", "8-30", "31-90", "90+"]
    levels = [lv["level"] for lv in after["level_distribution"]]
    assert levels == sorted(levels) and len(levels) <= 10


async def test_ai_analytics_latency_hours_and_breakdowns(
    client: httpx.AsyncClient, engine: AsyncEngine, db: AsyncSession
) -> None:
    """Far in the future, so only these rows fall in the hourly and trend
    windows; totals and percentiles cover every row, so they're checked on
    their own rows' function and model."""
    member = await signup(client)
    fn = f"fn-{uuid.uuid4().hex[:8]}"
    model = f"cerebras-old-{uuid.uuid4().hex[:6]}"  # an old provider's value still shows
    now = datetime(2098, 6, 1, 12, 0, tzinfo=UTC)
    rows = [  # (minutes before now, ms, input, output)
        (10, 100, 10, 5),
        (30, 300, 20, 10),
        (90, 200, 0, 0),
        (13 * 60, None, 5, 5),  # no recorded time: not in the latency figures
        (25 * 60, 400, 0, 0),  # outside the last 24 hours
    ]
    for minutes, ms, tokens_in, tokens_out in rows:
        await _log(
            engine,
            member,
            function_name=fn,
            model_used=model,
            response_time_ms=ms,
            input_tokens=tokens_in,
            output_tokens=tokens_out,
            created_at=now - timedelta(minutes=minutes),
        )

    a = await admin_stats.ai_analytics(db, now=now)
    assert len(a.calls_by_hour) == 24
    assert a.calls_by_hour[-1].start == now - timedelta(hours=1)
    assert [h.calls for h in a.calls_by_hour[-2:]] == [1, 2]  # 90 min ago; 10 and 30 min ago
    assert a.calls_by_hour[-14].calls == 1  # 13 h ago
    assert sum(h.calls for h in a.calls_by_hour) == 4
    assert (a.calls_last_hour, a.calls_last_12h, a.calls_previous_12h) == (2, 3, 1)

    [mine] = [m for m in a.models if m.model == model]
    assert (mine.calls, mine.avg_latency_ms, mine.tokens) == (5, 250, 55)


async def test_ai_analytics_percentiles(db: AsyncSession) -> None:
    """percentile_disc over the recorded times, as the old screen picked them
    from a sorted list."""
    a = await admin_stats.ai_analytics(db)
    assert 0 <= a.p50_ms <= a.p95_ms <= a.p99_ms
    assert a.input_tokens >= 0 and a.output_tokens >= 0
    assert len(a.functions) <= 5 and len(a.tools) <= 8


async def test_ai_analytics_route(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    admin = await _admin(client, engine)
    body = await _get(client, admin, "/ai/analytics")
    assert len(body["calls_by_hour"]) == 24
    assert "user_id" not in str(body)


async def _intervention(engine: AsyncEngine, user: dict, **values) -> None:
    columns = {
        "id": uuid.uuid4(),
        "user_id": user["user"]["id"],
        "trigger_type": "high_urges",
        "message": "private coach message",
        **values,
    }
    names = ", ".join(columns)
    params = ", ".join(f":{k}" for k in columns)
    async with engine.begin() as conn:
        await conn.execute(
            text(f"INSERT INTO ai_interventions ({names}) VALUES ({params})"), columns
        )


async def test_interventions_report(
    client: httpx.AsyncClient, engine: AsyncEngine, db: AsyncSession
) -> None:
    admin = await _admin(client, engine)
    before = await _get(client, admin, "/interventions")
    member = await signup(client)
    kind = f"kind_{uuid.uuid4().hex[:8]}"
    created = datetime.now(UTC) - timedelta(minutes=30)
    await _intervention(
        engine,
        member,
        trigger_type=kind,
        risk_score=0.9,
        was_acknowledged=True,
        acknowledged_at=created + timedelta(minutes=10),
        was_helpful=True,
        action_taken="talked_to_coach",
        created_at=created,
    )
    await _intervention(engine, member, trigger_type=kind, risk_score=0.45, was_helpful=False)
    await _intervention(engine, member, trigger_type=kind, risk_score=None)

    after = await _get(client, admin, "/interventions", tz="Asia/Kuala_Lumpur")
    assert after["total"] == before["total"] + 3
    assert after["acknowledged"] == before["acknowledged"] + 1
    assert after["helpful"] == before["helpful"] + 1
    assert after["not_helpful"] == before["not_helpful"] + 1
    assert after["no_feedback"] == before["no_feedback"] + 1
    risk = {b["label"]: b["count"] for b in after["risk_distribution"]}
    old = {b["label"]: b["count"] for b in before["risk_distribution"]}
    # Scores run from 0 to 1: 0.45 is past the check-in line, 0.9 past the urgent one.
    assert list(risk) == ["Low (below 0.40)", "Medium (0.40 to 0.69)", "High (0.70 and up)"]
    assert risk["Medium (0.40 to 0.69)"] == old["Medium (0.40 to 0.69)"] + 1
    assert risk["High (0.70 and up)"] == old["High (0.70 and up)"] + 1
    assert risk["Low (below 0.40)"] == old["Low (below 0.40)"]
    assert {"name": kind, "count": 3} in after["by_type"]
    assert len(after["per_day"]) == 90
    assert sum(d["count"] for d in after["per_day"]) >= 3

    newest = after["recent"][0]
    assert newest["trigger_type"] == kind
    assert "message" not in newest and "user_id" not in newest
    assert "private coach message" not in str(after)


async def test_interventions_days_are_the_admins(
    client: httpx.AsyncClient, engine: AsyncEngine, db: AsyncSession
) -> None:
    """20:00 UTC on 1 Jan 2097 is 04:00 on 2 Jan in Kuala Lumpur."""
    member = await signup(client)
    await _intervention(engine, member, created_at=datetime(2097, 1, 1, 20, 0, tzinfo=UTC))
    now = datetime(2097, 1, 2, 6, 0, tzinfo=UTC)

    kl = await admin_stats.interventions_report(db, ZoneInfo("Asia/Kuala_Lumpur"), now=now)
    utc = await admin_stats.interventions_report(db, UTC, now=now)
    assert (kl.per_day[-1].day.isoformat(), kl.per_day[-1].count) == ("2097-01-02", 1)
    assert (utc.per_day[-2].day.isoformat(), utc.per_day[-2].count) == ("2097-01-01", 1)
    assert utc.per_day[-1].count == 0


async def test_ai_analytics_over_a_range_of_days(
    client: httpx.AsyncClient, engine: AsyncEngine, db: AsyncSession
) -> None:
    """With days, totals and breakdowns count only that window; the hourly
    figures still cover the last 24 hours."""
    member = await signup(client)
    fn = f"fn-{uuid.uuid4().hex[:8]}"
    tool = f"tool_{uuid.uuid4().hex[:6]}"
    now = datetime(2099, 3, 1, 12, 0, tzinfo=UTC)
    for days_ago in (1, 5, 20):
        await _log(
            engine,
            member,
            function_name=fn,
            model_used=fn,
            tools_called=f'["{tool}"]',
            response_time_ms=100,
            created_at=now - timedelta(days=days_ago),
        )

    week = await admin_stats.ai_analytics(db, now=now, days=7)
    month = await admin_stats.ai_analytics(db, now=now, days=30)
    assert {"name": fn, "count": 2} in [f.model_dump() for f in week.functions]
    assert {"name": tool, "count": 2} in [t.model_dump() for t in week.tools]
    assert [m.calls for m in week.models if m.model == fn] == [2]
    assert [m.calls for m in month.models if m.model == fn] == [3]
    assert week.total_calls == 2  # far in the future: nothing else is that recent
    assert len(week.calls_by_hour) == 24


async def test_interventions_over_a_range_of_days(
    client: httpx.AsyncClient, engine: AsyncEngine, db: AsyncSession
) -> None:
    member = await signup(client)
    kind = f"kind_{uuid.uuid4().hex[:8]}"
    now = datetime(2099, 5, 1, 12, 0, tzinfo=UTC)
    for days_ago in (2, 40):
        await _intervention(
            engine, member, trigger_type=kind, created_at=now - timedelta(days=days_ago)
        )

    week = await admin_stats.interventions_report(db, UTC, now=now, days=7)
    quarter = await admin_stats.interventions_report(db, UTC, now=now, days=90)
    assert week.total == 1 and {"name": kind, "count": 1} in [t.model_dump() for t in week.by_type]
    assert quarter.total == 2
    assert len(week.per_day) == 7 and len(quarter.per_day) == 90
    assert [r.trigger_type for r in week.recent] == [kind]


async def test_the_day_range_is_checked(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    admin = await _admin(client, engine)
    body = await _get(client, admin, "/interventions", days=30)
    assert len(body["per_day"]) == 30
    for bad in (0, 400, "week"):
        response = await client.get(
            f"{API}/ai/analytics", headers=bearer(admin), params={"days": bad}
        )
        assert response.status_code == 422

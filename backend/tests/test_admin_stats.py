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
    assert set(rows[0]) == {"function_name", "error_message", "created_at"}  # no user id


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

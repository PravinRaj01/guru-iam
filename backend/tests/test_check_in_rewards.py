"""Streak and XP for a check-in, worked out by POST /check-ins (#35)."""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models.profile import Profile
from app.services import recovery as recovery_service
from app.services.ai.tools import actions
from app.services.ai.tools.base import ToolContext
from tests.conftest import bearer, signup

API = "/api/v1"
KL = ZoneInfo("Asia/Kuala_Lumpur")  # UTC+8, no daylight saving


@pytest.fixture
async def db(engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    async with AsyncSession(engine, expire_on_commit=False) as session:
        yield session


def _id(session: dict) -> uuid.UUID:
    return uuid.UUID(session["user"]["id"])


async def _set_profile(engine: AsyncEngine, user_id: uuid.UUID, **values: object) -> None:
    columns = ", ".join(f"{name} = :{name}" for name in values)
    async with engine.begin() as conn:
        await conn.execute(
            text(f"UPDATE profiles SET {columns} WHERE id = :id"), {"id": user_id, **values}
        )


async def _check_in(client: httpx.AsyncClient, session: dict) -> dict:
    response = await client.post(
        f"{API}/check-ins", headers=bearer(session), json={"mood": "Good", "urge_intensity": 2}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _profile(client: httpx.AsyncClient, session: dict) -> dict:
    return (await client.get(f"{API}/profiles/me", headers=bearer(session))).json()


# --- the rule, as a pure function -------------------------------------------


NOON = datetime(2026, 3, 10, 4, 0, tzinfo=UTC)  # 12:00 in Kuala Lumpur


@pytest.mark.parametrize(
    ("current", "last", "expected"),
    [
        (0, None, 1),  # first check-in ever
        (4, NOON - timedelta(days=1), 5),  # yesterday: one more
        (4, NOON - timedelta(hours=2), 4),  # earlier today: kept (the old page reset it to 1)
        (0, NOON - timedelta(hours=2), 1),  # same day but no streak recorded yet
        (4, NOON - timedelta(days=2), 1),  # a missed day starts again
        (4, NOON + timedelta(hours=1), 4),  # a clock behind the last check-in
    ],
)
def test_next_streak(current: int, last: datetime | None, expected: int) -> None:
    assert recovery_service.next_streak(current, last, NOON, KL) == expected


def test_next_streak_counts_the_users_calendar_days() -> None:
    last = datetime(2026, 3, 9, 15, 30, tzinfo=UTC)  # 23:30 on the 9th in Kuala Lumpur
    now = datetime(2026, 3, 9, 16, 30, tzinfo=UTC)  # 00:30 on the 10th there

    assert recovery_service.next_streak(3, last, now, KL) == 4
    assert recovery_service.next_streak(3, last, now, UTC) == 3  # still the 9th in UTC


def test_next_day_counts_even_within_24_hours() -> None:
    # Morning one day, a little earlier the next: under 24 hours, still a new day.
    last = datetime(2026, 3, 9, 1, 0, tzinfo=UTC)
    now = datetime(2026, 3, 10, 0, 30, tzinfo=UTC)

    assert recovery_service.next_streak(2, last, now, UTC) == 3


@pytest.mark.parametrize(("streak", "bonus"), [(1, 10), (5, 50), (10, 100), (40, 100)])
def test_streak_bonus_is_capped(streak: int, bonus: int) -> None:
    assert recovery_service.streak_bonus(streak) == bonus


def test_user_zone_falls_back_to_utc() -> None:
    assert recovery_service.user_zone({"timezone": "Asia/Kuala_Lumpur"}) == KL
    for preferences in (None, {}, {"timezone": ""}, {"timezone": "America"}, ["x"]):
        assert recovery_service.user_zone(preferences) == UTC


# --- through the API ---------------------------------------------------------


async def test_first_check_in_starts_the_streak(client: httpx.AsyncClient) -> None:
    me = await signup(client)

    created = await _check_in(client, me)

    assert created["mood"] == "Good"
    assert (created["xp_awarded"], created["streak_bonus"]) == (60, 10)
    assert (created["current_streak"], created["longest_streak"]) == (1, 1)
    profile = await _profile(client, me)
    assert (profile["xp"], profile["current_streak"], profile["longest_streak"]) == (60, 1, 1)
    assert profile["last_check_in"] is not None


async def test_check_in_the_next_day_adds_to_the_streak(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await signup(client)
    yesterday = datetime.now(UTC) - timedelta(days=1)
    await _set_profile(
        engine, _id(me), xp=100, current_streak=3, longest_streak=3, last_check_in=yesterday
    )

    created = await _check_in(client, me)

    assert (created["current_streak"], created["longest_streak"]) == (4, 4)
    assert (created["xp_awarded"], created["streak_bonus"]) == (90, 40)
    assert (await _profile(client, me))["xp"] == 190


async def test_second_check_in_the_same_day_keeps_the_streak(client: httpx.AsyncClient) -> None:
    me = await signup(client)
    await _check_in(client, me)

    again = await _check_in(client, me)

    assert again["current_streak"] == 1
    assert (await _profile(client, me))["xp"] == 120


async def test_missed_day_restarts_the_streak_but_keeps_the_longest(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await signup(client)
    three_days_ago = datetime.now(UTC) - timedelta(days=3)
    await _set_profile(
        engine, _id(me), current_streak=12, longest_streak=20, last_check_in=three_days_ago
    )

    created = await _check_in(client, me)

    assert (created["current_streak"], created["longest_streak"]) == (1, 20)
    assert created["xp_awarded"] == 60


async def test_long_streak_bonus_is_capped(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    me = await signup(client)
    yesterday = datetime.now(UTC) - timedelta(days=1)
    await _set_profile(engine, _id(me), current_streak=25, last_check_in=yesterday)

    created = await _check_in(client, me)

    assert created["current_streak"] == 26
    assert (created["xp_awarded"], created["streak_bonus"]) == (150, 100)


async def test_check_in_rewards_only_the_caller(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)

    await _check_in(client, alice)

    untouched = await _profile(client, bob)
    assert (untouched["xp"], untouched["current_streak"], untouched["last_check_in"]) == (
        0,
        0,
        None,
    )


@pytest.mark.parametrize(
    "body",
    [
        {"xp": 120},
        {"current_streak": 9},
        {"longest_streak": 9},
        {"last_check_in": "2026-01-01T00:00:00Z"},
    ],
)
async def test_profile_update_refuses_reward_fields(client: httpx.AsyncClient, body: dict) -> None:
    me = await signup(client)

    response = await client.patch(f"{API}/profiles/me", headers=bearer(me), json=body)

    assert response.status_code == 422
    profile = await _profile(client, me)
    assert (profile["xp"], profile["current_streak"], profile["longest_streak"]) == (0, 0, 0)


async def test_coach_check_in_earns_the_same(client: httpx.AsyncClient, db: AsyncSession) -> None:
    me = _id(await signup(client))
    profile = await db.get(Profile, me)
    ctx = ToolContext(
        db=db, user_id=me, profile=profile, language="en", user_texts=["Feeling good today"]
    )

    result = await actions.create_check_in.handler(ctx, actions.CheckInArgs(mood="good"))
    await db.commit()

    assert (result["xp_awarded"], result["current_streak"]) == (60, 1)
    saved = await db.get(Profile, me, populate_existing=True)
    assert saved is not None
    assert (saved.xp, saved.current_streak, saved.longest_streak) == (60, 1, 1)

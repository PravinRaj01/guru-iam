"""Levels follow XP on the server, and the level-up moment is claimed once (#244)."""

import asyncio
import importlib.util
import json
import uuid
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.services.levels import level_for_xp, xp_for_level
from tests.conftest import bearer, signup

API = "/api/v1"
PROFILE = f"{API}/profiles/me"
LEVEL_UP = f"{PROFILE}/level-up"
# A first check-in: 50 + a 10 XP streak bonus (no achievements to earn).
FIRST_CHECK_IN_XP = 60


@pytest.fixture
async def no_achievements(engine: AsyncEngine) -> AsyncIterator[None]:
    """An empty catalogue, so a check-in earns a known amount of XP. Emptied
    again afterwards, so nothing added here reaches other tests."""
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM achievements"))
    yield
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM achievements"))


def _id(session: dict) -> uuid.UUID:
    return uuid.UUID(session["user"]["id"])


async def _set_profile(engine: AsyncEngine, user_id: uuid.UUID, **values: object) -> None:
    columns = ", ".join(f"{name} = :{name}" for name in values)
    async with engine.begin() as conn:
        await conn.execute(
            text(f"UPDATE profiles SET {columns} WHERE id = :id"),  # noqa: S608
            {"id": user_id, **values},
        )


async def _check_in(client: httpx.AsyncClient, session: dict) -> None:
    response = await client.post(
        f"{API}/check-ins", headers=bearer(session), json={"mood": "Good", "urge_intensity": 2}
    )
    assert response.status_code == 201, response.text


async def _profile(client: httpx.AsyncClient, session: dict) -> dict:
    return (await client.get(PROFILE, headers=bearer(session))).json()


async def _claim(client: httpx.AsyncClient, session: dict) -> dict:
    response = await client.post(LEVEL_UP, headers=bearer(session))
    assert response.status_code == 200, response.text
    return response.json()


# --- the rule -----------------------------------------------------------------


@pytest.mark.parametrize(
    ("xp", "level"),
    [(0, 1), (199, 1), (200, 2), (499, 2), (500, 3), (899, 3), (900, 4), (1400, 5)],
)
def test_level_for_xp_matches_the_shared_rule(xp: int, level: int) -> None:
    assert level_for_xp(xp) == level


def test_xp_for_level_matches_the_shared_rule() -> None:
    # packages/shared/src/logic/achievements.ts xpForLevel
    assert [xp_for_level(n) for n in range(1, 6)] == [0, 200, 500, 900, 1400]


def test_migration_uses_the_same_rule() -> None:
    path = Path(__file__).parents[1] / "alembic" / "versions" / "0015_level_celebrated.py"
    spec = importlib.util.spec_from_file_location("migration_0015", path)
    assert spec is not None and spec.loader is not None
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    assert all(migration._level_for_xp(xp) == level_for_xp(xp) for xp in range(0, 6000, 7))


# --- raised with the XP ---------------------------------------------------------


@pytest.mark.usefixtures("no_achievements")
async def test_check_in_one_short_of_level_2_stays_at_level_1(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await signup(client)
    await _set_profile(engine, _id(me), xp=199 - FIRST_CHECK_IN_XP)

    await _check_in(client, me)

    profile = await _profile(client, me)
    assert (profile["xp"], profile["level"], profile["level_celebrated"]) == (199, 1, 1)


@pytest.mark.usefixtures("no_achievements")
async def test_check_in_that_reaches_200_xp_raises_the_level(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await signup(client)
    await _set_profile(engine, _id(me), xp=200 - FIRST_CHECK_IN_XP)

    await _check_in(client, me)

    profile = await _profile(client, me)
    assert (profile["xp"], profile["level"], profile["level_celebrated"]) == (200, 2, 1)


@pytest.mark.usefixtures("no_achievements")
async def test_several_levels_at_once_are_one_moment(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await signup(client)
    await _set_profile(engine, _id(me), xp=900 - FIRST_CHECK_IN_XP)

    await _check_in(client, me)

    assert (await _profile(client, me))["level"] == 4
    assert await _claim(client, me) == {"celebrate": True, "from_level": 1, "to_level": 4}


@pytest.mark.usefixtures("no_achievements")
async def test_achievement_xp_raises_the_level_too(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO achievements (title, description, icon, category, requirements, "
                "xp_reward) VALUES ('Big Step', '', 'award', 'check_in', CAST(:r AS jsonb), 140)"
            ),
            {"r": json.dumps({"check_ins": 1})},
        )
    me = await signup(client)

    await _check_in(client, me)  # 60 for the check-in + 140 for the achievement

    profile = await _profile(client, me)
    assert (profile["xp"], profile["level"]) == (200, 2)


async def test_patching_the_level_changes_nothing(client: httpx.AsyncClient) -> None:
    me = await signup(client)

    response = await client.patch(
        PROFILE, headers=bearer(me), json={"level": 5, "pseudonym": "Kai"}
    )

    assert response.status_code == 200, response.text
    assert (response.json()["level"], response.json()["pseudonym"]) == (1, "Kai")


# --- the moment, claimed once ---------------------------------------------------


async def test_level_up_requires_sign_in(client: httpx.AsyncClient) -> None:
    assert (await client.post(LEVEL_UP)).status_code == 401


async def test_nothing_to_celebrate_at_the_start(client: httpx.AsyncClient) -> None:
    me = await signup(client)
    assert await _claim(client, me) == {"celebrate": False, "from_level": 1, "to_level": 1}


async def test_a_new_level_is_celebrated_once(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await signup(client)
    await _set_profile(engine, _id(me), xp=500, level=3)

    first = await _claim(client, me)
    second = await _claim(client, me)

    assert first == {"celebrate": True, "from_level": 1, "to_level": 3}
    assert second == {"celebrate": False, "from_level": 3, "to_level": 3}
    assert (await _profile(client, me))["level_celebrated"] == 3


async def test_two_clients_asking_at_once_get_one_moment(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await signup(client)
    await _set_profile(engine, _id(me), xp=200, level=2)

    answers = await asyncio.gather(*(_claim(client, me) for _ in range(4)))

    assert sorted(a["celebrate"] for a in answers) == [False, False, False, True]


async def test_claiming_touches_only_your_own_moment(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    alice, bob = await signup(client), await signup(client)
    await _set_profile(engine, _id(alice), xp=200, level=2)

    assert (await _claim(client, bob))["celebrate"] is False
    assert await _claim(client, alice) == {"celebrate": True, "from_level": 1, "to_level": 2}


async def test_start_over_resets_the_celebrated_level(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await signup(client)
    await _set_profile(engine, _id(me), xp=500, level=3, level_celebrated=3)

    profile = (await client.post(f"{PROFILE}/reset", headers=bearer(me))).json()

    assert (profile["xp"], profile["level"], profile["level_celebrated"]) == (0, 1, 1)

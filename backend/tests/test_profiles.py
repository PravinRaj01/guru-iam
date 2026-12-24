"""/profiles and DELETE /auth/me: own-profile reads and writes, reset, and
account deletion. Each test also checks that a second user is untouched."""

import uuid

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import bearer, signup, unique_email

PROFILE = "/api/v1/profiles/me"


def _user_id(session: dict) -> uuid.UUID:
    return uuid.UUID(session["user"]["id"])


async def _seed_rows(engine: AsyncEngine, user_id: uuid.UUID) -> None:
    """One row in a few tables, including ones whose user_id has no foreign key."""
    async with engine.begin() as conn:
        params = {"u": user_id}
        await conn.execute(
            text("INSERT INTO check_ins (user_id, mood) VALUES (:u, 'good')"), params
        )
        await conn.execute(
            text("INSERT INTO journal_entries (user_id, content) VALUES (:u, 'entry')"), params
        )
        await conn.execute(
            text("INSERT INTO chat_messages (user_id, role, content) VALUES (:u, 'user', 'hi')"),
            params,
        )
        goal_id = (
            await conn.execute(
                text("INSERT INTO goals (user_id, title) VALUES (:u, 'goal') RETURNING id"),
                params,
            )
        ).scalar_one()
        await conn.execute(
            text(
                "INSERT INTO goal_completions (goal_id, user_id, completion_date) "
                "VALUES (:g, :u, current_date)"
            ),
            {"g": goal_id, "u": user_id},
        )
        await conn.execute(
            text("INSERT INTO coping_uses (user_id, tool) VALUES (:u, 'breathing')"), params
        )


async def _count_rows(engine: AsyncEngine, user_id: uuid.UUID) -> dict[str, int]:
    counts = {}
    async with engine.connect() as conn:
        for table in (
            "check_ins",
            "journal_entries",
            "chat_messages",
            "goals",
            "goal_completions",
            "coping_uses",
        ):
            counts[table] = (
                await conn.execute(
                    text(f"SELECT count(*) FROM {table} WHERE user_id = :u"),  # noqa: S608
                    {"u": user_id},
                )
            ).scalar_one()
    return counts


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", PROFILE),
        ("PATCH", PROFILE),
        ("POST", f"{PROFILE}/reset"),
        ("DELETE", "/api/v1/auth/me"),
    ],
)
async def test_requires_sign_in(client: httpx.AsyncClient, method: str, path: str) -> None:
    response = await client.request(method, path, json={})
    assert response.status_code == 401


async def test_read_own_profile(client: httpx.AsyncClient) -> None:
    email = unique_email()
    response = await client.post(
        "/api/v1/auth/signup",
        json={"email": email, "password": "correct-horse", "pseudonym": "Sam"},
    )
    session = response.json()

    profile = (await client.get(PROFILE, headers=bearer(session))).json()

    assert profile["id"] == session["user"]["id"]
    assert profile["pseudonym"] == "Sam"
    assert profile["onboarding_completed"] is False
    assert profile["level"] == 1
    assert profile["preferred_language"] == "en"
    assert profile["privacy_settings"]["share_milestones"] is False


async def test_update_changes_only_own_profile(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)

    response = await client.patch(
        PROFILE,
        headers=bearer(alice),
        json={
            "addiction_type": "alcohol",
            "sobriety_start_date": "2026-01-01T00:00:00Z",
            "onboarding_completed": True,
            "preferred_language": "ms",
            "privacy_settings": {"share_milestones": True},
        },
    )

    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["addiction_type"] == "alcohol"
    assert updated["onboarding_completed"] is True
    assert updated["preferred_language"] == "ms"
    assert updated["privacy_settings"] == {"share_milestones": True}

    untouched = (await client.get(PROFILE, headers=bearer(bob))).json()
    assert untouched["addiction_type"] is None
    assert untouched["onboarding_completed"] is False
    assert untouched["xp"] == 0


async def test_update_leaves_unsent_fields_alone(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    await client.patch(PROFILE, headers=bearer(session), json={"pseudonym": "First"})

    response = await client.patch(
        PROFILE, headers=bearer(session), json={"preferred_language": "ta"}
    )

    assert response.json()["pseudonym"] == "First"
    assert response.json()["preferred_language"] == "ta"


async def test_update_can_clear_nullable_fields(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    await client.patch(PROFILE, headers=bearer(session), json={"addiction_type": "gaming"})

    response = await client.patch(PROFILE, headers=bearer(session), json={"addiction_type": None})

    assert response.status_code == 200
    assert response.json()["addiction_type"] is None


async def test_update_sets_and_clears_a_built_in_background(client: httpx.AsyncClient) -> None:
    session, other = await signup(client), await signup(client)

    response = await client.patch(
        PROFILE, headers=bearer(session), json={"background_image_url": "/backgrounds/mist.svg"}
    )

    assert response.status_code == 200, response.text
    assert response.json()["background_image_url"] == "/backgrounds/mist.svg"
    other_profile = (await client.get(PROFILE, headers=bearer(other))).json()
    assert other_profile["background_image_url"] is None

    cleared = await client.patch(
        PROFILE, headers=bearer(session), json={"background_image_url": None}
    )
    assert cleared.status_code == 200
    assert cleared.json()["background_image_url"] is None


@pytest.mark.parametrize(
    "body",
    [
        {"id": str(uuid.uuid4())},  # can't move to another profile
        {"user_id": str(uuid.uuid4())},
        {"addiction_type": "coffee"},
        {"addiction_type": "food"},  # removed (#67)
        {"preferred_language": "fr"},
        {"level": 0},
        {"sobriety_start_date": None},
        {"onboarding_completed": None},
        {"background_image_url": "https://example.com/tracker.png"},  # outside address (#120)
        {"background_image_url": "/backgrounds/../secret.svg"},
        {"background_image_url": "/illustrations/8.webp"},  # not a background
    ],
)
async def test_update_rejects_bad_input(client: httpx.AsyncClient, body: dict) -> None:
    session = await signup(client)

    response = await client.patch(PROFILE, headers=bearer(session), json=body)

    assert response.status_code == 422


async def test_reset_clears_own_data_only(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    alice, bob = await signup(client), await signup(client)
    alice_id, bob_id = _user_id(alice), _user_id(bob)
    await client.patch(PROFILE, headers=bearer(alice), json={"onboarding_completed": True})
    async with engine.begin() as conn:  # XP, level and streaks are earned (#35, #244)
        await conn.execute(
            text("UPDATE profiles SET xp = 500, level = 3, current_streak = 9 WHERE id = :id"),
            {"id": alice_id},
        )
    await _seed_rows(engine, alice_id)
    await _seed_rows(engine, bob_id)

    response = await client.post(f"{PROFILE}/reset", headers=bearer(alice))

    assert response.status_code == 200, response.text
    profile = response.json()
    assert (profile["xp"], profile["level"], profile["current_streak"]) == (0, 1, 0)
    assert profile["onboarding_completed"] is False
    assert set((await _count_rows(engine, alice_id)).values()) == {0}
    assert set((await _count_rows(engine, bob_id)).values()) == {1}
    # The account survives a reset.
    assert (await client.get("/api/v1/auth/me", headers=bearer(alice))).status_code == 200


async def test_delete_account_removes_user_and_data(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    email = unique_email()
    alice, bob = await signup(client, email=email), await signup(client)
    alice_id, bob_id = _user_id(alice), _user_id(bob)
    await _seed_rows(engine, alice_id)
    await _seed_rows(engine, bob_id)

    response = await client.delete("/api/v1/auth/me", headers=bearer(alice))

    assert response.status_code == 204
    assert set((await _count_rows(engine, alice_id)).values()) == {0}
    assert set((await _count_rows(engine, bob_id)).values()) == {1}
    async with engine.connect() as conn:
        for table, column in (("users", "id"), ("profiles", "id"), ("refresh_tokens", "user_id")):
            remaining = (
                await conn.execute(
                    text(f"SELECT count(*) FROM {table} WHERE {column} = :u"),  # noqa: S608
                    {"u": alice_id},
                )
            ).scalar_one()
            assert remaining == 0, table
    # The old token and password no longer work.
    assert (await client.get(PROFILE, headers=bearer(alice))).status_code == 401
    login = await client.post(
        "/api/v1/auth/login", json={"email": email, "password": "correct-horse"}
    )
    assert login.status_code == 401
    assert (await client.get(PROFILE, headers=bearer(bob))).status_code == 200

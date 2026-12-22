"""/goals, goal completions and achievements: users only see and change their
own goals, and achievements are awarded on the server."""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import CATALOGUE, bearer, signup

API = "/api/v1"


async def _earned(client: httpx.AsyncClient, session: dict) -> set[str]:
    response = await client.get(f"{API}/achievements", headers=bearer(session))
    return {a["title"] for a in response.json() if a["earned_at"]}


async def _new_goal(client: httpx.AsyncClient, session: dict, **fields) -> dict:
    body = {"title": "No alcohol", "target_days": 7, **fields}
    response = await client.post(f"{API}/goals", headers=bearer(session), json=body)
    assert response.status_code == 201, response.text
    return response.json()


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/goals"),
        ("POST", "/goals"),
        ("PATCH", f"/goals/{uuid.uuid4()}"),
        ("DELETE", f"/goals/{uuid.uuid4()}"),
        ("GET", "/goal-completions"),
        ("POST", f"/goals/{uuid.uuid4()}/completions"),
        ("DELETE", f"/goals/{uuid.uuid4()}/completions/2026-01-01"),
        ("GET", "/achievements"),
        ("GET", "/achievements/progress"),
        ("POST", "/achievements/evaluate"),
    ],
)
async def test_requires_sign_in(client: httpx.AsyncClient, method: str, path: str) -> None:
    response = await client.request(method, f"{API}{path}", json={})
    assert response.status_code == 401


async def test_goal_lifecycle(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    goal = await _new_goal(
        client,
        session,
        description="one week",
        start_date="2026-12-01T00:00:00Z",
        end_date="2026-12-08T00:00:00Z",
    )
    assert goal["user_id"] == session["user"]["id"]
    assert goal["completed"] is False

    updated = await client.patch(
        f"{API}/goals/{goal['id']}",
        headers=bearer(session),
        json={"title": "Two weeks", "target_days": 14, "description": None},
    )
    assert updated.status_code == 200, updated.text
    assert (updated.json()["title"], updated.json()["target_days"]) == ("Two weeks", 14)
    assert updated.json()["description"] is None

    listed = (await client.get(f"{API}/goals", headers=bearer(session))).json()
    assert [g["id"] for g in listed] == [goal["id"]]

    deleted = await client.delete(f"{API}/goals/{goal['id']}", headers=bearer(session))
    assert deleted.status_code == 204
    assert (await client.get(f"{API}/goals", headers=bearer(session))).json() == []


async def test_other_users_goals_are_not_found(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)
    goal = await _new_goal(client, alice)
    path = f"{API}/goals/{goal['id']}"

    assert (await client.get(f"{API}/goals", headers=bearer(bob))).json() == []
    assert (
        await client.patch(path, headers=bearer(bob), json={"completed": True})
    ).status_code == 404
    assert (await client.delete(path, headers=bearer(bob))).status_code == 404
    assert (
        await client.post(
            f"{path}/completions", headers=bearer(bob), json={"completion_date": "2026-12-01"}
        )
    ).status_code == 404
    assert (
        await client.delete(f"{path}/completions/2026-12-01", headers=bearer(bob))
    ).status_code == 404

    still_there = (await client.get(f"{API}/goals", headers=bearer(alice))).json()
    assert still_there[0]["completed"] is False


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"title": ""},
        {"title": "x", "target_days": -1},
        {"title": "x", "user_id": str(uuid.uuid4())},
    ],
)
async def test_create_goal_rejects_bad_input(client: httpx.AsyncClient, body: dict) -> None:
    session = await signup(client)
    response = await client.post(f"{API}/goals", headers=bearer(session), json=body)
    assert response.status_code == 422


async def test_update_goal_refuses_null_title(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    goal = await _new_goal(client, session)
    response = await client.patch(
        f"{API}/goals/{goal['id']}", headers=bearer(session), json={"title": None}
    )
    assert response.status_code == 422


async def test_completions_mark_and_undo_days(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)
    goal = await _new_goal(client, alice)
    path = f"{API}/goals/{goal['id']}/completions"

    first = await client.post(path, headers=bearer(alice), json={"completion_date": "2026-12-01"})
    again = await client.post(path, headers=bearer(alice), json={"completion_date": "2026-12-01"})
    await client.post(path, headers=bearer(alice), json={"completion_date": "2026-12-02"})

    assert first.status_code == 201, first.text
    assert again.status_code == 409
    days = (await client.get(f"{API}/goal-completions", headers=bearer(alice))).json()
    assert [d["completion_date"] for d in days] == ["2026-12-01", "2026-12-02"]
    assert (await client.get(f"{API}/goal-completions", headers=bearer(bob))).json() == []

    undone = await client.delete(f"{path}/2026-12-01", headers=bearer(alice))
    assert undone.status_code == 204
    days = (await client.get(f"{API}/goal-completions", headers=bearer(alice))).json()
    assert [d["completion_date"] for d in days] == ["2026-12-02"]


@pytest.mark.usefixtures("catalogue")
async def test_achievements_list_catalogue_with_earned_flag(client: httpx.AsyncClient) -> None:
    session = await signup(client)

    response = await client.get(f"{API}/achievements", headers=bearer(session))

    assert response.status_code == 200
    rows = response.json()
    assert len(rows) == len(CATALOGUE)
    assert [r["xp_reward"] for r in rows] == sorted(r["xp_reward"] for r in rows)
    assert all(r["earned_at"] is None for r in rows)


@pytest.mark.usefixtures("catalogue")
async def test_progress_counts_only_your_own_rows(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)
    for mood in ("good", "okay"):
        await client.post(f"{API}/check-ins", headers=bearer(alice), json={"mood": mood})
    goal = await _new_goal(client, alice)
    await client.patch(f"{API}/goals/{goal['id']}", headers=bearer(alice), json={"completed": True})
    await _new_goal(client, alice)  # not completed, so not counted

    mine = (await client.get(f"{API}/achievements/progress", headers=bearer(alice))).json()
    assert mine["check_ins"] == 2
    assert mine["completed_goals"] == 1
    assert mine["journal_entries"] == 0
    assert set(mine) == {"check_ins", "completed_goals", "journal_entries", "days_sober", "streak"}

    theirs = (await client.get(f"{API}/achievements/progress", headers=bearer(bob))).json()
    assert theirs["check_ins"] == 0
    assert theirs["completed_goals"] == 0


@pytest.mark.usefixtures("catalogue")
async def test_check_in_and_goal_award_achievements(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)

    await client.post(f"{API}/check-ins", headers=bearer(alice), json={"mood": "good"})
    assert await _earned(client, alice) == {"First Step"}

    goal = await _new_goal(client, alice)
    await client.patch(f"{API}/goals/{goal['id']}", headers=bearer(alice), json={"completed": True})
    assert await _earned(client, alice) == {"First Step", "Goal Getter"}

    # Un-completing the goal keeps the award.
    await client.patch(
        f"{API}/goals/{goal['id']}", headers=bearer(alice), json={"completed": False}
    )
    assert "Goal Getter" in await _earned(client, alice)

    assert await _earned(client, bob) == set()


@pytest.mark.usefixtures("catalogue")
async def test_streak_and_days_sober_award_achievements(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    session = await signup(client)
    async with engine.begin() as conn:  # six days in a row, the last one yesterday
        await conn.execute(
            text("UPDATE profiles SET current_streak = 6, last_check_in = :at WHERE id = :id"),
            {"at": datetime.now(UTC) - timedelta(days=1), "id": session["user"]["id"]},
        )

    # The seventh check-in makes the streak 7 before achievements are checked.
    await client.post(f"{API}/check-ins", headers=bearer(session), json={"mood": "Good"})
    assert await _earned(client, session) == {"First Step", "Week Warrior"}

    long_ago = (datetime.now(UTC) - timedelta(days=120)).isoformat()
    await client.patch(
        f"{API}/profiles/me", headers=bearer(session), json={"sobriety_start_date": long_ago}
    )
    assert await _earned(client, session) == {"First Step", "Week Warrior", "Century Club"}


@pytest.mark.usefixtures("catalogue")
async def test_evaluate_awards_without_a_triggering_write(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    session = await signup(client)
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "UPDATE profiles SET sobriety_start_date = now() - interval '101 days' "
                "WHERE id = :u"
            ),
            {"u": uuid.UUID(session["user"]["id"])},
        )

    first = await client.post(f"{API}/achievements/evaluate", headers=bearer(session))
    second = await client.post(f"{API}/achievements/evaluate", headers=bearer(session))

    assert first.status_code == 200
    assert len(first.json()) == 1
    assert second.json() == []
    assert await _earned(client, session) == {"Century Club"}

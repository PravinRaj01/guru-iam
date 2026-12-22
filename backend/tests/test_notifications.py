"""/notifications: the in-app list behind the top-bar bell (#143)."""

import json
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import bearer, signup

API = "/api/v1"


async def add(engine: AsyncEngine, me: dict, kind: str, minutes_ago: int, **data) -> str:
    """Inserts a notification the way the scheduled jobs would; returns its id."""
    async with engine.begin() as conn:
        return str(
            await conn.scalar(
                text(
                    "INSERT INTO notifications (user_id, type, data, url, dedupe_key, created_at)"
                    " VALUES (:u, :t, CAST(:d AS jsonb), '/check-in', :k, :at) RETURNING id"
                ),
                {
                    "u": me["user"]["id"],
                    "t": kind,
                    "d": json.dumps(data),
                    "k": f"{kind}:{uuid.uuid4()}",
                    "at": datetime.now(UTC) - timedelta(minutes=minutes_ago),
                },
            )
        )


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", ""),
        ("POST", "/read"),
        ("POST", "/unread"),
        ("DELETE", ""),
        ("DELETE", f"/{uuid.uuid4()}"),
    ],
)
async def test_notifications_need_a_signed_in_user(
    client: httpx.AsyncClient, method: str, path: str
) -> None:
    response = await client.request(method, f"{API}/notifications{path}", json={})
    assert response.status_code == 401


async def test_the_list_is_newest_first_with_the_unread_count(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    alice = await signup(client)
    await add(engine, alice, "daily_reminder", 90, streak=3)
    await add(engine, alice, "milestone_alert", 5, days=7)
    await add(engine, alice, "weekly_report", 30, check_ins=2)

    response = await client.get(f"{API}/notifications", headers=bearer(alice))

    assert response.status_code == 200
    body = response.json()
    assert [n["type"] for n in body["items"]] == [
        "milestone_alert",
        "weekly_report",
        "daily_reminder",
    ]
    assert body["items"][0]["data"] == {"days": 7}
    assert body["items"][0]["read_at"] is None
    assert body["unread"] == 3

    # The count covers every unread row, not only the ones returned.
    limited = await client.get(f"{API}/notifications?limit=1", headers=bearer(alice))
    assert (len(limited.json()["items"]), limited.json()["unread"]) == (1, 3)


async def test_notifications_are_private(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    alice, bob = await signup(client), await signup(client)
    mine = await add(engine, alice, "daily_reminder", 1, streak=0)

    theirs = await client.get(f"{API}/notifications", headers=bearer(bob))
    assert theirs.json() == {"items": [], "unread": 0}

    # Bob can't mark Alice's as read, by id or with "all".
    by_id = await client.post(
        f"{API}/notifications/read", headers=bearer(bob), json={"ids": [mine]}
    )
    assert (by_id.status_code, by_id.json()) == (200, {"unread": 0})
    await client.post(f"{API}/notifications/read", headers=bearer(bob), json={})
    still = await client.get(f"{API}/notifications", headers=bearer(alice))
    assert still.json()["unread"] == 1


async def test_marking_read_by_id_and_all(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    alice = await signup(client)
    first = await add(engine, alice, "daily_reminder", 20, streak=1)
    await add(engine, alice, "milestone_alert", 10, days=3)
    await add(engine, alice, "weekly_report", 5, check_ins=4)

    one = await client.post(
        f"{API}/notifications/read", headers=bearer(alice), json={"ids": [first]}
    )
    assert one.json() == {"unread": 2}
    listed = (await client.get(f"{API}/notifications", headers=bearer(alice))).json()
    read_at = {n["id"]: n["read_at"] for n in listed["items"]}
    assert read_at[first] is not None

    # Marking it again keeps the first time it was read.
    await client.post(f"{API}/notifications/read", headers=bearer(alice), json={"ids": [first]})
    again = (await client.get(f"{API}/notifications", headers=bearer(alice))).json()
    assert {n["id"]: n["read_at"] for n in again["items"]}[first] == read_at[first]

    every = await client.post(f"{API}/notifications/read", headers=bearer(alice), json={})
    assert every.json() == {"unread": 0}


@pytest.mark.parametrize(
    "body",
    [
        {"ids": ["not-a-uuid"]},
        {"ids": [str(uuid.uuid4())] * 101},
        {"user_id": str(uuid.uuid4())},
    ],
)
async def test_mark_read_rejects_bad_input(client: httpx.AsyncClient, body: dict) -> None:
    alice = await signup(client)
    response = await client.post(f"{API}/notifications/read", headers=bearer(alice), json=body)
    assert response.status_code == 422


async def test_reset_clears_the_bell(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    alice = await signup(client)
    await add(engine, alice, "daily_reminder", 1, streak=2)

    reset = await client.post(f"{API}/profiles/me/reset", headers=bearer(alice))

    assert reset.status_code in (200, 204), reset.text
    listed = await client.get(f"{API}/notifications", headers=bearer(alice))
    assert listed.json() == {"items": [], "unread": 0}


async def test_marking_unread_again(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    alice, bob = await signup(client), await signup(client)
    mine = await add(engine, alice, "milestone_alert", 1, days=7)
    await client.post(f"{API}/notifications/read", headers=bearer(alice), json={})

    # Bob can't touch it.
    theirs = await client.post(
        f"{API}/notifications/unread", headers=bearer(bob), json={"ids": [mine]}
    )
    assert theirs.json() == {"unread": 0}
    assert (await client.get(f"{API}/notifications", headers=bearer(alice))).json()["unread"] == 0

    again = await client.post(
        f"{API}/notifications/unread", headers=bearer(alice), json={"ids": [mine]}
    )
    assert again.json() == {"unread": 1}
    empty = await client.post(
        f"{API}/notifications/unread", headers=bearer(alice), json={"ids": []}
    )
    assert empty.status_code == 422


async def test_removing_one_and_clearing_all(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    alice, bob = await signup(client), await signup(client)
    first = await add(engine, alice, "daily_reminder", 3, streak=1)
    await add(engine, alice, "weekly_report", 2, check_ins=1)
    kept = await add(engine, bob, "milestone_alert", 1, days=3)

    # Someone else's, or one that isn't there: 404, and nothing removed.
    assert (
        await client.delete(f"{API}/notifications/{kept}", headers=bearer(alice))
    ).status_code == 404
    assert (
        await client.delete(f"{API}/notifications/{uuid.uuid4()}", headers=bearer(alice))
    ).status_code == 404

    assert (
        await client.delete(f"{API}/notifications/{first}", headers=bearer(alice))
    ).status_code == 204
    left = (await client.get(f"{API}/notifications", headers=bearer(alice))).json()
    assert [n["type"] for n in left["items"]] == ["weekly_report"]

    assert (await client.delete(f"{API}/notifications", headers=bearer(alice))).status_code == 204
    assert (await client.get(f"{API}/notifications", headers=bearer(alice))).json() == {
        "items": [],
        "unread": 0,
    }
    # Clearing hers left Bob's alone.
    assert len((await client.get(f"{API}/notifications", headers=bearer(bob))).json()["items"]) == 1

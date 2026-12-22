"""/check-ins, /relapses, /coping-activities and /coping-uses: each user sees
and writes only their own rows."""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import bearer, signup

API = "/api/v1"


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/check-ins"),
        ("POST", "/check-ins"),
        ("GET", "/relapses"),
        ("POST", "/relapses"),
        ("GET", "/coping-activities"),
        ("GET", "/coping-uses"),
        ("POST", "/coping-uses"),
    ],
)
async def test_requires_sign_in(client: httpx.AsyncClient, method: str, path: str) -> None:
    response = await client.request(method, f"{API}{path}", json={})
    assert response.status_code == 401


async def test_check_ins_are_private(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)

    created = await client.post(
        f"{API}/check-ins",
        headers=bearer(alice),
        json={"mood": "good", "urge_intensity": 3, "notes": "calm day"},
    )

    assert created.status_code == 201, created.text
    row = created.json()
    assert row["user_id"] == alice["user"]["id"]
    assert (row["mood"], row["urge_intensity"], row["notes"]) == ("good", 3, "calm day")

    mine = (await client.get(f"{API}/check-ins", headers=bearer(alice))).json()
    theirs = (await client.get(f"{API}/check-ins", headers=bearer(bob))).json()
    assert [r["id"] for r in mine] == [row["id"]]
    assert theirs == []


async def test_check_in_ignores_a_user_id_in_the_body(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)

    response = await client.post(
        f"{API}/check-ins",
        headers=bearer(alice),
        json={"mood": "good", "user_id": bob["user"]["id"]},
    )

    assert response.status_code == 422
    assert (await client.get(f"{API}/check-ins", headers=bearer(bob))).json() == []


@pytest.mark.parametrize(
    "body",
    [{}, {"mood": ""}, {"mood": "ok", "urge_intensity": 11}, {"mood": "ok", "urge_intensity": -1}],
)
async def test_check_in_rejects_bad_input(client: httpx.AsyncClient, body: dict) -> None:
    session = await signup(client)
    response = await client.post(f"{API}/check-ins", headers=bearer(session), json=body)
    assert response.status_code == 422


async def test_check_ins_filter_order_and_limit(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    session = await signup(client)
    user_id = uuid.UUID(session["user"]["id"])
    now = datetime.now(UTC)
    async with engine.begin() as conn:
        for days_ago in (40, 10, 2, 1):
            await conn.execute(
                text("INSERT INTO check_ins (user_id, mood, created_at) VALUES (:u, :m, :t)"),
                {"u": user_id, "m": f"d{days_ago}", "t": now - timedelta(days=days_ago)},
            )

    def moods(response: httpx.Response) -> list[str]:
        return [r["mood"] for r in response.json()]

    headers = bearer(session)
    newest_first = await client.get(f"{API}/check-ins", headers=headers)
    assert moods(newest_first) == ["d1", "d2", "d10", "d40"]

    week = await client.get(
        f"{API}/check-ins",
        headers=headers,
        params={"since": (now - timedelta(days=7)).isoformat(), "order": "asc"},
    )
    assert moods(week) == ["d2", "d1"]

    window = await client.get(
        f"{API}/check-ins",
        headers=headers,
        params={
            "since": (now - timedelta(days=30)).isoformat(),
            "until": (now - timedelta(days=5)).isoformat(),
        },
    )
    assert moods(window) == ["d10"]

    latest = await client.get(f"{API}/check-ins", headers=headers, params={"limit": 1})
    assert moods(latest) == ["d1"]


async def test_relapses_are_private_and_default_to_now(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)
    before = datetime.now(UTC) - timedelta(seconds=5)

    response = await client.post(f"{API}/relapses", headers=bearer(alice), json={})
    older = await client.post(
        f"{API}/relapses",
        headers=bearer(alice),
        json={"relapse_date": "2026-01-01T00:00:00Z", "notes": "party", "triggers": ["stress"]},
    )

    assert response.status_code == 201, response.text
    assert datetime.fromisoformat(response.json()["relapse_date"]) >= before
    assert older.json()["triggers"] == ["stress"]
    mine = (await client.get(f"{API}/relapses", headers=bearer(alice))).json()
    assert [r["id"] for r in mine] == [response.json()["id"], older.json()["id"]]
    latest = await client.get(f"{API}/relapses", headers=bearer(alice), params={"limit": 1})
    assert [r["id"] for r in latest.json()] == [response.json()["id"]]
    assert (await client.get(f"{API}/relapses", headers=bearer(bob))).json() == []


async def test_a_relapse_starts_the_sober_count_again(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)
    start = "2026-06-01T00:00:00Z"
    for who in (alice, bob):
        await client.patch(
            f"{API}/profiles/me", headers=bearer(who), json={"sobriety_start_date": start}
        )

    async def started(who: dict) -> datetime:
        me = (await client.get(f"{API}/profiles/me", headers=bearer(who))).json()
        return datetime.fromisoformat(me["sobriety_start_date"])

    # One logged for before the current start doesn't move it back.
    await client.post(
        f"{API}/relapses", headers=bearer(alice), json={"relapse_date": "2026-01-01T00:00:00Z"}
    )
    assert await started(alice) == datetime.fromisoformat(start)

    saved = await client.post(f"{API}/relapses", headers=bearer(alice), json={})
    assert await started(alice) == datetime.fromisoformat(saved.json()["relapse_date"])
    assert await started(bob) == datetime.fromisoformat(start)  # only her own


async def test_a_relapse_date_without_a_timezone_is_read_as_utc(
    client: httpx.AsyncClient,
) -> None:
    who = await signup(client)
    await client.patch(
        f"{API}/profiles/me",
        headers=bearer(who),
        json={"sobriety_start_date": "2026-06-01T00:00:00Z"},
    )
    saved = await client.post(
        f"{API}/relapses", headers=bearer(who), json={"relapse_date": "2026-07-01T10:00:00"}
    )
    assert saved.status_code == 201
    me = (await client.get(f"{API}/profiles/me", headers=bearer(who))).json()
    assert datetime.fromisoformat(me["sobriety_start_date"]) == datetime.fromisoformat(
        "2026-07-01T10:00:00+00:00"
    )


async def test_coping_activities_are_private_and_most_used_first(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    alice, bob = await signup(client), await signup(client)
    async with engine.begin() as conn:
        for name, used in (("walk", 2), ("breathe", 9), ("call", 5)):
            await conn.execute(
                text(
                    "INSERT INTO coping_activities (user_id, activity_name, category, times_used) "
                    "VALUES (:u, :n, 'physical', :t)"
                ),
                {"u": uuid.UUID(alice["user"]["id"]), "n": name, "t": used},
            )

    top = await client.get(f"{API}/coping-activities", headers=bearer(alice), params={"limit": 2})

    assert [r["activity_name"] for r in top.json()] == ["breathe", "call"]
    assert (await client.get(f"{API}/coping-activities", headers=bearer(bob))).json() == []


async def test_coping_uses_are_private_and_dated(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    alice, bob = await signup(client), await signup(client)
    async with engine.begin() as conn:  # one from yesterday
        await conn.execute(
            text(
                "INSERT INTO coping_uses (user_id, tool, created_at) "
                "VALUES (:u, 'breathing', now() - interval '1 day')"
            ),
            {"u": uuid.UUID(alice["user"]["id"])},
        )

    done = await client.post(
        f"{API}/coping-uses",
        headers=bearer(alice),
        json={"tool": "meditation", "name": "Body scan", "user_id": bob["user"]["id"]},
    )
    assert done.status_code == 422  # no user_id from the body
    done = await client.post(
        f"{API}/coping-uses",
        headers=bearer(alice),
        json={"tool": "meditation", "name": "Body scan"},
    )
    assert done.status_code == 201, done.text
    assert (done.json()["tool"], done.json()["name"]) == ("meditation", "Body scan")

    since = (datetime.now(UTC) - timedelta(hours=1)).isoformat()
    today = await client.get(f"{API}/coping-uses", headers=bearer(alice), params={"since": since})
    every = await client.get(f"{API}/coping-uses", headers=bearer(alice))
    assert [u["tool"] for u in today.json()] == ["meditation"]
    assert [u["tool"] for u in every.json()] == ["meditation", "breathing"]
    assert (await client.get(f"{API}/coping-uses", headers=bearer(bob))).json() == []


@pytest.mark.parametrize("body", [{"tool": "nap"}, {}, {"tool": "strategy", "name": "x" * 201}])
async def test_coping_use_rejects_bad_input(client: httpx.AsyncClient, body: dict) -> None:
    alice = await signup(client)
    response = await client.post(f"{API}/coping-uses", headers=bearer(alice), json=body)
    assert response.status_code == 422

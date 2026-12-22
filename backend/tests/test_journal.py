"""/journal-entries: users only see and change their own entries, and
writing entries earns the journal achievements."""

import asyncio
import uuid

import httpx
import pytest

from tests.conftest import bearer, signup

API = "/api/v1"
PATH = f"{API}/journal-entries"


async def _new_entry(client: httpx.AsyncClient, session: dict, **fields) -> dict:
    body = {"title": "Day one", "content": "Felt calm after the walk.", **fields}
    response = await client.post(PATH, headers=bearer(session), json=body)
    assert response.status_code == 201, response.text
    return response.json()


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/journal-entries"),
        ("POST", "/journal-entries"),
        ("PATCH", f"/journal-entries/{uuid.uuid4()}"),
        ("DELETE", f"/journal-entries/{uuid.uuid4()}"),
    ],
)
async def test_journal_routes_need_sign_in(
    client: httpx.AsyncClient, method: str, path: str
) -> None:
    response = await client.request(method, f"{API}{path}")
    assert response.status_code == 401


async def test_create_list_edit_delete(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    entry = await _new_entry(client, session)
    assert entry["title"] == "Day one"
    assert entry["sentiment"] is None

    edited = await client.patch(
        f"{PATH}/{entry['id']}",
        headers=bearer(session),
        json={"title": None, "content": "Rewritten"},
    )
    assert edited.status_code == 200, edited.text
    body = edited.json()
    assert (body["title"], body["content"]) == (None, "Rewritten")
    assert body["updated_at"] >= entry["updated_at"]

    listed = (await client.get(PATH, headers=bearer(session))).json()
    assert [e["id"] for e in listed] == [entry["id"]]

    deleted = await client.delete(f"{PATH}/{entry['id']}", headers=bearer(session))
    assert deleted.status_code == 204
    assert (await client.get(PATH, headers=bearer(session))).json() == []


async def test_list_order_range_and_limit(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    first = await _new_entry(client, session, title="first")
    await asyncio.sleep(0.01)
    second = await _new_entry(client, session, title="second")

    newest = (await client.get(PATH, headers=bearer(session))).json()
    assert [e["title"] for e in newest] == ["second", "first"]

    oldest = (await client.get(PATH, headers=bearer(session), params={"order": "asc"})).json()
    assert [e["title"] for e in oldest] == ["first", "second"]

    one = (await client.get(PATH, headers=bearer(session), params={"limit": 1})).json()
    assert [e["title"] for e in one] == ["second"]

    since = (
        await client.get(PATH, headers=bearer(session), params={"since": second["created_at"]})
    ).json()
    assert [e["title"] for e in since] == ["second"]
    until = (
        await client.get(PATH, headers=bearer(session), params={"until": first["created_at"]})
    ).json()
    assert [e["title"] for e in until] == ["first"]


async def test_other_users_entries_are_not_found(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)
    entry = await _new_entry(client, alice)
    path = f"{PATH}/{entry['id']}"

    assert (await client.get(PATH, headers=bearer(bob))).json() == []
    assert (
        await client.patch(path, headers=bearer(bob), json={"content": "mine now"})
    ).status_code == 404
    assert (await client.delete(path, headers=bearer(bob))).status_code == 404

    still_there = (await client.get(PATH, headers=bearer(alice))).json()
    assert still_there[0]["content"] == entry["content"]


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"content": ""},
        {"content": "x" * 20_001},
        {"content": "x", "title": "t" * 201},
        {"content": "x", "user_id": str(uuid.uuid4())},
        {"content": "x", "sentiment": {"label": "positive"}},
    ],
)
async def test_create_rejects_bad_input(client: httpx.AsyncClient, body: dict) -> None:
    session = await signup(client)
    response = await client.post(PATH, headers=bearer(session), json=body)
    assert response.status_code == 422


@pytest.mark.parametrize(
    "body",
    [{"content": None}, {"content": ""}, {"user_id": "x"}, {"sentiment": {"label": "positive"}}],
)
async def test_update_rejects_bad_input(client: httpx.AsyncClient, body: dict) -> None:
    session = await signup(client)
    entry = await _new_entry(client, session)
    response = await client.patch(f"{PATH}/{entry['id']}", headers=bearer(session), json=body)
    assert response.status_code == 422


@pytest.mark.usefixtures("catalogue")
async def test_first_entry_earns_journal_journey(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    await _new_entry(client, session)

    achievements = (await client.get(f"{API}/achievements", headers=bearer(session))).json()
    earned = {a["title"] for a in achievements if a["earned_at"]}
    assert earned == {"Journal Journey"}


@pytest.mark.usefixtures("catalogue")
async def test_an_achievement_pays_its_xp_once_and_stays(client: httpx.AsyncClient) -> None:
    """#173: the reward was shown but never added to the profile."""
    session = await signup(client)

    async def xp() -> int:
        return (await client.get(f"{API}/profiles/me", headers=bearer(session))).json()["xp"]

    first = await _new_entry(client, session)
    assert await xp() == 10  # Journal Journey

    await client.delete(f"{PATH}/{first['id']}", headers=bearer(session))
    await _new_entry(client, session)

    assert await xp() == 10  # kept, and not paid again
    achievements = (await client.get(f"{API}/achievements", headers=bearer(session))).json()
    assert {a["title"] for a in achievements if a["earned_at"]} == {"Journal Journey"}

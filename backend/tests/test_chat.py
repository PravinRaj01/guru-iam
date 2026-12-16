"""/conversations and their messages: users only see and change their own
chat history."""

import asyncio
import uuid

import httpx
import pytest

from tests.conftest import bearer, signup

API = "/api/v1/conversations"


async def _new_conversation(client: httpx.AsyncClient, session: dict, **body) -> dict:
    response = await client.post(API, headers=bearer(session), json=body)
    assert response.status_code == 201, response.text
    return response.json()


async def _say(client: httpx.AsyncClient, session: dict, conv: dict, content: str, **extra):
    body = {"role": "user", "content": content, **extra}
    response = await client.post(f"{API}/{conv['id']}/messages", headers=bearer(session), json=body)
    assert response.status_code == 201, response.text
    return response.json()


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", ""),
        ("POST", ""),
        ("GET", f"/{uuid.uuid4()}"),
        ("PATCH", f"/{uuid.uuid4()}"),
        ("DELETE", f"/{uuid.uuid4()}"),
        ("GET", f"/{uuid.uuid4()}/messages"),
        ("POST", f"/{uuid.uuid4()}/messages"),
        ("DELETE", f"/{uuid.uuid4()}/messages"),
    ],
)
async def test_chat_routes_need_sign_in(client: httpx.AsyncClient, method: str, path: str) -> None:
    assert (await client.request(method, f"{API}{path}")).status_code == 401


async def test_conversation_lifecycle(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    conv = await _new_conversation(client, session)
    assert conv["title"] == "New Conversation"

    fetched = await client.get(f"{API}/{conv['id']}", headers=bearer(session))
    assert fetched.json()["id"] == conv["id"]

    renamed = await client.patch(
        f"{API}/{conv['id']}", headers=bearer(session), json={"title": "Cravings at night"}
    )
    assert renamed.json()["title"] == "Cravings at night"

    await _say(client, session, conv, "hello")
    deleted = await client.delete(f"{API}/{conv['id']}", headers=bearer(session))
    assert deleted.status_code == 204
    assert (await client.get(API, headers=bearer(session))).json() == []
    gone = await client.get(f"{API}/{conv['id']}/messages", headers=bearer(session))
    assert gone.status_code == 404


async def test_messages_in_order_and_bump_the_conversation(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    older = await _new_conversation(client, session, title="older")
    await asyncio.sleep(0.01)
    newer = await _new_conversation(client, session, title="newer")
    titles = [c["title"] for c in (await client.get(API, headers=bearer(session))).json()]
    assert titles == ["newer", "older"]

    await _say(client, session, older, "first")
    reply = await _say(
        client,
        session,
        older,
        "second",
        role="assistant",
        metadata={"tools_used": ["get_recent_moods"]},
    )
    assert reply["metadata"] == {"tools_used": ["get_recent_moods"]}

    messages = (await client.get(f"{API}/{older['id']}/messages", headers=bearer(session))).json()
    assert [(m["role"], m["content"]) for m in messages] == [
        ("user", "first"),
        ("assistant", "second"),
    ]
    assert messages[0]["metadata"] == {}

    titles = [c["title"] for c in (await client.get(API, headers=bearer(session))).json()]
    assert titles == ["older", "newer"]
    one = await client.get(API, headers=bearer(session), params={"limit": 1})
    assert [c["title"] for c in one.json()] == ["older"]
    assert newer["id"] != older["id"]


async def test_clear_messages_keeps_the_conversation(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    conv = await _new_conversation(client, session)
    await _say(client, session, conv, "one")
    await _say(client, session, conv, "two")

    cleared = await client.delete(f"{API}/{conv['id']}/messages", headers=bearer(session))
    assert cleared.status_code == 204
    messages = await client.get(f"{API}/{conv['id']}/messages", headers=bearer(session))
    assert messages.json() == []
    assert (await client.get(f"{API}/{conv['id']}", headers=bearer(session))).status_code == 200


async def test_other_users_conversations_are_not_found(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)
    conv = await _new_conversation(client, alice)
    await _say(client, alice, conv, "private")
    path = f"{API}/{conv['id']}"

    assert (await client.get(API, headers=bearer(bob))).json() == []
    assert (await client.get(path, headers=bearer(bob))).status_code == 404
    assert (
        await client.patch(path, headers=bearer(bob), json={"title": "mine"})
    ).status_code == 404
    assert (await client.get(f"{path}/messages", headers=bearer(bob))).status_code == 404
    assert (
        await client.post(
            f"{path}/messages", headers=bearer(bob), json={"role": "user", "content": "hi"}
        )
    ).status_code == 404
    assert (await client.delete(f"{path}/messages", headers=bearer(bob))).status_code == 404
    assert (await client.delete(path, headers=bearer(bob))).status_code == 404

    messages = (await client.get(f"{path}/messages", headers=bearer(alice))).json()
    assert [m["content"] for m in messages] == ["private"]
    assert (await client.get(path, headers=bearer(alice))).json()["title"] == "New Conversation"


@pytest.mark.parametrize(
    "body",
    [
        {"role": "system", "content": "x"},
        {"role": "user", "content": ""},
        {"role": "user", "content": "x" * 20_001},
        {"role": "user", "content": "x", "user_id": str(uuid.uuid4())},
    ],
)
async def test_add_message_rejects_bad_input(client: httpx.AsyncClient, body: dict) -> None:
    session = await signup(client)
    conv = await _new_conversation(client, session)
    response = await client.post(f"{API}/{conv['id']}/messages", headers=bearer(session), json=body)
    assert response.status_code == 422


@pytest.mark.parametrize("body", [{"title": ""}, {"title": "t" * 201}, {}, {"user_id": "x"}])
async def test_rename_rejects_bad_input(client: httpx.AsyncClient, body: dict) -> None:
    session = await signup(client)
    conv = await _new_conversation(client, session)
    response = await client.patch(f"{API}/{conv['id']}", headers=bearer(session), json=body)
    assert response.status_code == 422

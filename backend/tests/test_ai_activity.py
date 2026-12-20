"""GET /ai/activity, the AI Observability page (#27): a user's own calls,
check-ins and weekly counts, and never anyone else's."""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import bearer, signup

ACTIVITY = "/api/v1/ai/activity"


async def _insert(engine: AsyncEngine, table: str, **values) -> None:
    columns = {"id": uuid.uuid4(), **values}
    names = ", ".join(columns)
    params = ", ".join(f"CAST(:{k} AS jsonb)" if k == "tools_called" else f":{k}" for k in columns)
    async with engine.begin() as conn:
        await conn.execute(text(f"INSERT INTO {table} ({names}) VALUES ({params})"), columns)


async def _log(engine: AsyncEngine, user: dict, **values) -> None:
    row = {"function_name": "chat-with-ai", "input_summary": "what they typed", **values}
    await _insert(engine, "ai_observability_logs", user_id=user["user"]["id"], **row)


async def test_needs_a_signed_in_user(client: httpx.AsyncClient) -> None:
    assert (await client.get(ACTIVITY)).status_code == 401


async def test_own_calls_check_ins_and_weekly_counts(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await signup(client)
    now = datetime.now(UTC)
    await _log(engine, me, tools_called='["get_user_progress"]', response_time_ms=900)
    await _log(engine, me, error_message="gemini: overloaded (HTTP 503)")
    await _log(engine, me, created_at=now - timedelta(days=10))
    await _insert(
        engine,
        "ai_interventions",
        user_id=me["user"]["id"],
        trigger_type="high_urges",
        message="Checking in on you",
    )
    async with engine.begin() as conn:
        conversation = uuid.uuid4()
        await conn.execute(
            text("INSERT INTO conversations (id, user_id, title) VALUES (:id, :uid, 'Chat')"),
            {"id": conversation, "uid": me["user"]["id"]},
        )
        await conn.execute(
            text(
                "INSERT INTO chat_messages (id, conversation_id, user_id, role, content)"
                " VALUES (:id, :c, :uid, 'user', 'hello')"
            ),
            {"id": uuid.uuid4(), "c": conversation, "uid": me["user"]["id"]},
        )

    body = (await client.get(ACTIVITY, headers=bearer(me))).json()

    assert len(body["calls"]) == 3
    assert (body["calls_this_week"], body["calls_last_week"]) == (2, 1)
    assert body["chat_messages_this_week"] == 1
    assert [c["message"] for c in body["check_ins"]] == ["Checking in on you"]
    assert set(body["calls"][0]) == {
        "id",
        "function_name",
        "tools_called",
        "response_time_ms",
        "error_message",
        "created_at",
    }
    assert "what they typed" not in str(body)  # the summaries stay on the server


async def test_another_users_rows_are_never_included(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    a, b = await signup(client), await signup(client)
    await _log(engine, b, function_name="b-only")
    await _insert(
        engine,
        "ai_interventions",
        user_id=b["user"]["id"],
        trigger_type="recent_relapse",
        message="B's check-in",
    )

    body = (await client.get(ACTIVITY, headers=bearer(a))).json()

    assert body["calls"] == [] and body["check_ins"] == []
    assert body["calls_this_week"] == 0
    assert "B's check-in" not in str(body)

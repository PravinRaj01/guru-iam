"""GET /admin/ai/health is admin-only, and the AI log rows drive the per-user
limits (AI_PLAN.md §5, §9)."""

import time
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.db.session import SessionLocal
from app.services.ai import observability
from app.services.llm_gateway import AllProvidersFailed, Attempt, Completion, ErrorKind
from tests.ai_fakes import FakeAI
from tests.conftest import bearer, signup

HEALTH = "/api/v1/admin/ai/health"


async def test_health_needs_an_admin(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    member = await signup(client)
    assert (await client.get(HEALTH)).status_code == 401
    assert (await client.get(HEALTH, headers=bearer(member))).status_code == 403


async def test_health_lists_every_chain_entry(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    admin = await signup(client)
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO user_roles (user_id, role) VALUES (:id, 'admin')"),
            {"id": admin["user"]["id"]},
        )
    fake_ai.models["groq"] = [
        "openai/gpt-oss-20b",
        "openai/gpt-oss-120b",
        "openai/gpt-oss-safeguard-20b",
        "whisper-large-v3-turbo",
    ]
    fake_ai.models["gemini"] = ["gemini-3.5-flash-lite"]
    fake_ai.models["sealion"] = ["aisingapore/Qwen-SEA-LION-v4.5-27B-IT"]

    response = await client.get(HEALTH, headers=bearer(admin))
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is False
    gone = [m for m in body["models"] if m["status"] != "ok"]
    assert gone == [
        {
            "chain": "chat_regional",
            "model": "sealion:aisingapore/Gemma-SEA-LION-v4-27B-IT",
            "status": "model-gone",
            "detail": "not in the model list",
        }
    ]
    assert {
        "chain": "transcribe",
        "model": "groq:whisper-large-v3-turbo",
        "status": "ok",
        "detail": "",
    } in body["models"]
    # Listing models costs nothing: no chat call was made
    assert fake_ai.calls == []


def _completion(*failed: Attempt) -> Completion:
    return Completion(
        text="hi",
        provider="gemini",
        model="m",
        prompt_tokens=7,
        completion_tokens=3,
        failed_before=list(failed),
    )


def test_fallback_summary_leaves_out_unkeyed_providers() -> None:
    completion = _completion(
        Attempt("sealion:x", ErrorKind.NOT_CONFIGURED),
        Attempt("groq:y", ErrorKind.RATE_LIMIT, "HTTP 429"),
    )
    assert observability.fallback_summary(completion) == "groq:y: rate-limit (HTTP 429)"
    assert observability.fallback_summary(_completion()) is None


def test_clip_scrubs_and_shortens() -> None:
    clipped = observability.clip("call me on 012-345 6789 " + "x" * 300)
    assert clipped.startswith("call me on [phone] ")
    assert len(clipped) == observability.SUMMARY_CHARS and clipped.endswith("…")
    assert observability.clip("") is None


async def test_log_rows_and_limits(client: httpx.AsyncClient) -> None:
    me = uuid.UUID((await signup(client))["user"]["id"])
    other = uuid.UUID((await signup(client))["user"]["id"])
    started = time.monotonic()
    async with SessionLocal() as db:
        ok = observability.record(
            db,
            user_id=me,
            function_name="chat-with-ai",
            started=started,
            completion=_completion(Attempt("groq:y", ErrorKind.TIMEOUT, "no answer in 20s")),
            router_category="support",
            router_heuristic="chat",
        )
        failed = observability.record(
            db,
            user_id=me,
            function_name="chat-with-ai",
            started=started,
            error=AllProvidersFailed([Attempt("groq:y", ErrorKind.SERVER, "HTTP 500")]),
        )
        await db.commit()
        assert (ok.model_used, ok.input_tokens, ok.output_tokens) == ("gemini:m", 7, 3)
        assert ok.fallback_from == "groq:y: timeout (no answer in 20s)" and ok.error_message is None
        assert (ok.router_category, ok.router_heuristic) == ("support", "chat")
        assert failed.error_message == "groq:y: server (HTTP 500)" == failed.fallback_from
        assert failed.model_used is None

        limits = (observability.Limit(3, timedelta(minutes=1)),)
        await observability.enforce_limits(db, me, observability.CHAT_FUNCTIONS, limits)
        observability.record(db, user_id=me, function_name="chat-with-ai", started=started)
        await db.commit()
        with pytest.raises(HTTPException) as caught:
            await observability.enforce_limits(db, me, observability.CHAT_FUNCTIONS, limits)
        assert caught.value.status_code == 429
        assert caught.value.headers == {"Retry-After": "60"}

        # Counted per user and per function
        await observability.enforce_limits(db, other, observability.CHAT_FUNCTIONS, limits)
        await observability.enforce_limits(db, me, ("generate-motivation",), limits)
        # Only rows inside the window count
        since = datetime.now(UTC) + timedelta(seconds=1)
        assert await observability.recent_count(db, me, observability.CHAT_FUNCTIONS, since) == 0

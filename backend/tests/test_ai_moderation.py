"""The model layer of community moderation: it runs after the rules, blocks
what the policy forbids, fails open, logs every model call (also refusals)
and never uses the poster's own model."""

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import settings
from app.services import llm_gateway
from app.services.moderation import BLOCKED_PREFIX, NEGATIVE_REASON, POLICY
from tests.ai_fakes import FakeAI, chat, error
from tests.conftest import bearer, signup

API = "/api/v1/community"
SAFEGUARD = "groq:openai/gpt-oss-safeguard-20b"
GEMINI = "gemini:gemini-3.5-flash-lite"


async def _logs(engine: AsyncEngine, user_id: str) -> list[dict]:
    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT function_name, model_used, response_summary, error_message, "
                "fallback_from FROM ai_observability_logs WHERE user_id = :id ORDER BY created_at"
            ),
            {"id": user_id},
        )
        return [dict(r._mapping) for r in rows]


async def test_model_blocks_what_the_policy_forbids(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    fake_ai.reply(
        SAFEGUARD, chat('{"violation": true, "reason": "Offers to sell alcohol to members."}')
    )
    me = await signup(client)
    response = await client.post(
        f"{API}/posts", headers=bearer(me), json={"message": "DM me, I can get you a bottle cheap"}
    )
    assert response.status_code == 422
    assert response.json()["detail"] == f"{BLOCKED_PREFIX}: Offers to sell alcohol to members."

    # The policy is the system message; the post is the user message, alone
    sent = fake_ai.calls[0][1]["messages"]
    assert sent == [
        {"role": "system", "content": POLICY},
        {"role": "user", "content": "DM me, I can get you a bottle cheap"},
    ]
    # The refusal is logged even though nothing was saved
    [log] = await _logs(engine, me["user"]["id"])
    assert log["function_name"] == "moderate-content"
    assert log["model_used"] == SAFEGUARD
    assert log["response_summary"].startswith("blocked:")
    assert log["error_message"] is None


async def test_allowed_post_is_saved_with_its_log(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    fake_ai.reply(SAFEGUARD, error(429)).reply(GEMINI, chat('{"violation": false, "reason": ""}'))
    me = await signup(client)
    response = await client.post(
        f"{API}/posts", headers=bearer(me), json={"message": "Rough night, but still sober."}
    )
    assert response.status_code == 201, response.text
    [log] = await _logs(engine, me["user"]["id"])
    assert (log["model_used"], log["response_summary"]) == (GEMINI, "allowed")
    # A fallback that answered is not an error
    assert log["error_message"] is None
    assert log["fallback_from"].startswith(f"{SAFEGUARD}: rate-limit")


async def test_fails_open_when_no_model_answers(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    fake_ai.reply(SAFEGUARD, error(503)).reply(GEMINI, error(500))
    me = await signup(client)
    response = await client.post(f"{API}/posts", headers=bearer(me), json={"message": "Day 3."})
    assert response.status_code == 201
    [log] = await _logs(engine, me["user"]["id"])
    assert log["model_used"] is None
    assert "overloaded" in log["error_message"] and "server" in log["error_message"]


async def test_rules_answer_first(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    me = await signup(client)
    response = await client.post(
        f"{API}/posts", headers=bearer(me), json={"message": "you are such a loser"}
    )
    assert (response.status_code, response.json()["detail"]) == (422, NEGATIVE_REASON)
    assert fake_ai.calls == []
    assert await _logs(engine, me["user"]["id"]) == []


async def test_no_key_means_rules_only(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    # conftest blanks every provider key
    me = await signup(client)
    response = await client.post(f"{API}/posts", headers=bearer(me), json={"message": "Week 2!"})
    assert response.status_code == 201
    assert await _logs(engine, me["user"]["id"]) == []


async def test_same_text_is_asked_once(client: httpx.AsyncClient, fake_ai: FakeAI) -> None:
    fake_ai.reply(SAFEGUARD, chat('{"violation": false}'))
    me = await signup(client)
    post = await client.post(f"{API}/posts", headers=bearer(me), json={"message": "One month."})
    assert post.status_code == 201
    edit = await client.patch(
        f"{API}/posts/{post.json()['id']}", headers=bearer(me), json={"message": "One month."}
    )
    assert edit.status_code == 200
    assert len(fake_ai.calls) == 1


async def test_comments_are_moderated_too(client: httpx.AsyncClient, fake_ai: FakeAI) -> None:
    fake_ai.reply(SAFEGUARD, chat('{"violation": false}'))
    me = await signup(client)
    post = await client.post(f"{API}/posts", headers=bearer(me), json={"message": "Day 10."})
    fake_ai.reply(SAFEGUARD, chat('{"violation": true, "reason": "Spam."}'))
    comment = await client.post(
        f"{API}/posts/{post.json()['id']}/comments",
        headers=bearer(me),
        json={"content": "great work, see my profile"},
    )
    assert (comment.status_code, comment.json()["detail"]) == (422, f"{BLOCKED_PREFIX}: Spam.")


async def test_posters_own_model_is_never_used(
    client: httpx.AsyncClient, fake_ai: FakeAI, monkeypatch
) -> None:
    async def sender(model, body, time_limit):  # would always allow
        return httpx.Response(200, json=chat('{"violation": false}'))

    llm_gateway.register_own_model_sender(sender)
    llm_gateway.use_own_model(llm_gateway.OwnModel("https://x.example/v1", "k", "mine"))
    monkeypatch.setattr(settings, "ai_chain_moderation", SAFEGUARD)
    fake_ai.reply(SAFEGUARD, chat('{"violation": true, "reason": "Harassment."}'))
    me = await signup(client)
    response = await client.post(f"{API}/posts", headers=bearer(me), json={"message": "hmm"})
    assert response.status_code == 422
    assert fake_ai.labels() == [SAFEGUARD]

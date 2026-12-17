"""Bring your own model (AI_PLAN.md §6a): the address checks, the pinned
connection, the encrypted key, the /ai/model routes and the routing of every
AI route to the user's endpoint, with no fallback to the shared providers.

The user's endpoint is a fake transport; DNS answers come from `ADDRESSES`."""

import gzip
import json
from collections.abc import Iterator

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import settings
from app.services.ai import own_model
from app.services.ai.own_model import OwnModelError
from tests.ai_fakes import FakeAI, chat
from tests.conftest import bearer, signup

API = "/api/v1"
MODEL_URL = f"{API}/ai/model"
HOST = "models.example.org"
BASE = f"https://{HOST}/v1"
PUBLIC_IP = "93.184.216.34"
KEY = "sk-test-0123456789abcd"  # a made-up test value
SAFEGUARD = "groq:openai/gpt-oss-safeguard-20b"


class FakeEndpoint(httpx.AsyncBaseTransport):
    """A user's OpenAI-compatible endpoint. Without scripted replies it does
    what the connection test asks: a tool call when offered tools, the JSON
    when asked for JSON, "OK" otherwise."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.replies: list[httpx.Response] = []
        self.refuse_json_mode = False
        self.no_tools = False
        self.status: int | None = None

    def reply(self, *texts: str) -> None:
        self.replies = [httpx.Response(200, json=chat(t)) for t in texts]

    def bodies(self) -> list[dict]:
        return [json.loads(r.content) for r in self.requests if r.url.path.endswith("completions")]

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        await request.aread()
        self.requests.append(request)
        if self.status is not None:
            return httpx.Response(self.status, json={"error": {"message": "nope"}})
        if request.url.path.endswith("/audio/transcriptions"):
            return httpx.Response(200, json={"text": "hello"})
        if self.replies:
            return self.replies.pop(0) if len(self.replies) > 1 else self.replies[0]
        body = json.loads(request.content)
        if "response_format" in body and self.refuse_json_mode:
            return httpx.Response(400, json={"error": {"message": "response_format unsupported"}})
        if body.get("tools") and not self.no_tools:
            call = {
                "id": "call_1",
                "type": "function",
                "function": {"name": "get_weather", "arguments": '{"city": "Kuala Lumpur"}'},
            }
            return httpx.Response(200, json=chat("", tool_calls=[call], finish="tool_calls"))
        last = (body.get("messages") or [{"content": ""}])[-1]["content"]
        if "JSON object" in last:
            return httpx.Response(200, json=chat('{"ok": true}'))
        return httpx.Response(200, json=chat("OK"))


ADDRESSES: dict[str, list[str]] = {}


@pytest.fixture
def endpoint(fake_ai: FakeAI, monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeEndpoint]:
    fake = FakeEndpoint()

    async def resolve(host: str, port: int) -> list[str]:
        if host not in ADDRESSES and not host.endswith("example.org"):
            raise OSError("not found")
        return ADDRESSES.get(host, [PUBLIC_IP])

    monkeypatch.setattr(own_model, "_resolve", resolve)
    monkeypatch.setattr(settings, "ai_keys_secret", "test-secret-" + "x" * 32)
    own_model.set_transport(fake)
    own_model.register()
    ADDRESSES.clear()
    try:
        yield fake
    finally:
        own_model.set_transport(None)
        ADDRESSES.clear()


def _body(**overrides: object) -> dict:
    return {"base_url": BASE, "api_key": KEY, "chat_model": "my-model", **overrides}


async def _save(client: httpx.AsyncClient, me: dict, **overrides: object) -> httpx.Response:
    return await client.put(MODEL_URL, headers=bearer(me), json=_body(**overrides))


async def _logs(engine: AsyncEngine, user_id: str) -> list[dict]:
    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT function_name, model_used, row_to_json(l)::text AS whole "
                "FROM ai_observability_logs l WHERE user_id = :id ORDER BY created_at"
            ),
            {"id": user_id},
        )
        return [dict(r._mapping) for r in rows]


# --- the address -----------------------------------------------------------------


@pytest.mark.parametrize(
    ("url", "addresses", "says"),
    [
        ("http://models.example.org/v1", None, "https://"),
        ("https://user:pw@models.example.org/v1", None, "key box"),
        ("https://models.example.org/v1", ["10.0.0.5"], "private or local"),
        ("https://models.example.org/v1", ["127.0.0.1"], "private or local"),
        ("https://models.example.org/v1", ["169.254.169.254"], "private or local"),
        ("https://models.example.org/v1", ["::1"], "private or local"),
        ("https://models.example.org/v1", ["::ffff:127.0.0.1"], "private or local"),
        ("https://models.example.org/v1", ["64:ff9b::7f00:1"], "private or local"),
        ("https://models.example.org/v1", ["::a9fe:a9fe"], "private or local"),
        ("https://models.example.org/v1", [PUBLIC_IP, "192.168.1.2"], "private or local"),
        ("https://nowhere.invalid/v1", None, "couldn't be found"),
    ],
)
async def test_addresses_that_are_refused(
    endpoint: FakeEndpoint, url: str, addresses: list[str] | None, says: str
) -> None:
    if addresses is not None:
        ADDRESSES[HOST] = addresses
    with pytest.raises(OwnModelError) as caught:
        await own_model.check_endpoint(url)
    assert says in caught.value.message


async def test_the_connection_goes_to_the_checked_address(endpoint: FakeEndpoint) -> None:
    """The name is looked up once; the request goes to that address, while TLS
    and the Host header keep the name (no DNS rebinding)."""
    response = await own_model.post(f"{BASE}/chat/completions", KEY, json={}, time_limit=5)
    [request] = endpoint.requests
    assert response.status_code == 200
    assert request.url.host == PUBLIC_IP
    assert request.headers["host"] == HOST
    assert request.extensions["sni_hostname"] == HOST
    assert request.headers["authorization"] == f"Bearer {KEY}"


async def test_a_public_nat64_address_is_allowed(endpoint: FakeEndpoint) -> None:
    ADDRESSES[HOST] = ["64:ff9b::5db8:d822"]  # wraps 93.184.216.34
    assert await own_model.check_endpoint(BASE) == "64:ff9b::5db8:d822"


async def test_an_oversized_answer_is_stopped(endpoint: FakeEndpoint) -> None:
    endpoint.replies = [httpx.Response(200, content=b"x" * (own_model.MAX_RESPONSE + 1))]
    with pytest.raises(OwnModelError) as caught:
        await own_model.post(f"{BASE}/chat/completions", KEY, json={}, time_limit=5)
    assert caught.value.message == own_model.TOO_LARGE


async def test_a_compressed_answer_is_read(endpoint: FakeEndpoint) -> None:
    body = json.dumps(chat("OK")).encode()
    endpoint.replies = [
        httpx.Response(200, headers={"content-encoding": "gzip"}, content=gzip.compress(body))
    ]
    response = await own_model.post(f"{BASE}/chat/completions", KEY, json={}, time_limit=5)
    assert response.json() == chat("OK")


async def test_redirects_arent_followed(endpoint: FakeEndpoint) -> None:
    endpoint.replies = [httpx.Response(302, headers={"location": "https://10.0.0.5/"})]
    response = await own_model.post(f"{BASE}/chat/completions", KEY, json={}, time_limit=5)
    assert response.status_code == 302
    assert len(endpoint.requests) == 1


def test_pasted_full_endpoints_are_trimmed() -> None:
    assert own_model.normalize_url(f" {BASE}/chat/completions/ ") == BASE
    assert own_model.normalize_url(f"{BASE}/") == BASE


def test_keys_are_encrypted(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ai_keys_secret", "first-secret-" + "a" * 32)
    token = own_model.encrypt(KEY)
    assert KEY not in token
    assert own_model.decrypt(token) == KEY
    assert own_model.key_hint(KEY) == "abcd"
    assert own_model.key_hint("short") == ""

    monkeypatch.setattr(settings, "ai_keys_secret", "another-secret-" + "b" * 32)
    with pytest.raises(OwnModelError) as caught:
        own_model.decrypt(token)
    assert caught.value.status == 503


# --- the routes ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("method", "path"),
    [("GET", ""), ("PUT", ""), ("DELETE", ""), ("POST", "/test")],
)
async def test_routes_need_sign_in(client: httpx.AsyncClient, method: str, path: str) -> None:
    response = await client.request(method, f"{MODEL_URL}{path}", json=_body())
    assert response.status_code == 401


async def test_shared_by_default(client: httpx.AsyncClient, endpoint: FakeEndpoint) -> None:
    me = await signup(client)
    body = (await client.get(MODEL_URL, headers=bearer(me))).json()
    assert body == {"mode": "shared", "available": True, "test_report": []}


async def test_not_available_without_a_secret(
    client: httpx.AsyncClient, endpoint: FakeEndpoint, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "ai_keys_secret", "")
    me = await signup(client)
    assert (await client.get(MODEL_URL, headers=bearer(me))).json()["available"] is False
    for method, path in (("POST", "/test"), ("PUT", "")):
        response = await client.request(
            method, f"{MODEL_URL}{path}", headers=bearer(me), json=_body()
        )
        assert response.status_code == 503
    assert endpoint.requests == []


async def test_the_connection_test(
    client: httpx.AsyncClient, engine: AsyncEngine, endpoint: FakeEndpoint, fake_ai: FakeAI
) -> None:
    me = await signup(client)
    response = await client.post(f"{MODEL_URL}/test", headers=bearer(me), json=_body())
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["passed"] is True
    assert [c["key"] for c in body["checks"]] == ["address", "chat", "json", "tools"]
    assert body["checks"][2]["detail"] == "JSON mode works."
    assert all(b["model"] == "my-model" for b in endpoint.bodies())
    assert fake_ai.calls == []

    [log] = await _logs(engine, me["user"]["id"])
    assert log["function_name"] == "own-model-test"
    assert log["model_used"] == "own:my-model"
    assert HOST not in log["whole"] and KEY not in log["whole"]
    # Testing saves nothing.
    assert (await client.get(MODEL_URL, headers=bearer(me))).json()["mode"] == "shared"


async def test_json_without_json_mode(client: httpx.AsyncClient, endpoint: FakeEndpoint) -> None:
    endpoint.refuse_json_mode = True
    me = await signup(client)
    body = (await client.post(f"{MODEL_URL}/test", headers=bearer(me), json=_body())).json()
    json_check = body["checks"][2]
    assert json_check["ok"] is True
    assert "isn't supported" in json_check["detail"]

    assert (await _save(client, me)).status_code == 200
    endpoint.requests.clear()
    await client.post(f"{API}/ai/triggers", headers=bearer(me), json={"text": "a hard day"})
    assert all("response_format" not in b for b in endpoint.bodies())


async def test_a_model_without_tools_fails(
    client: httpx.AsyncClient, endpoint: FakeEndpoint
) -> None:
    endpoint.no_tools = True
    me = await signup(client)
    body = (await client.post(f"{MODEL_URL}/test", headers=bearer(me), json=_body())).json()
    assert body["passed"] is False
    tools = next(c for c in body["checks"] if c["key"] == "tools")
    assert "instead of calling the tool" in tools["detail"]

    saved = await _save(client, me)
    assert saved.status_code == 422
    assert "Calls tools" in saved.json()["detail"]
    assert (await client.get(MODEL_URL, headers=bearer(me))).json()["mode"] == "shared"


async def test_a_private_address_makes_no_calls(
    client: httpx.AsyncClient, endpoint: FakeEndpoint
) -> None:
    ADDRESSES[HOST] = ["10.1.2.3"]
    me = await signup(client)
    body = (await client.post(f"{MODEL_URL}/test", headers=bearer(me), json=_body())).json()
    assert body["passed"] is False
    assert body["checks"] == [
        {
            "key": "address",
            "label": "The address can be reached",
            "required": True,
            "ok": False,
            "detail": "The address is private or local. iam-sober can only call endpoints "
            "on the public internet.",
        }
    ]
    assert endpoint.requests == []


async def test_saving_stores_the_key_encrypted_and_never_returns_it(
    client: httpx.AsyncClient, engine: AsyncEngine, endpoint: FakeEndpoint
) -> None:
    me = await signup(client)
    response = await _save(client, me, base_url=f"{BASE}/chat/completions")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["mode"] == "own"
    assert body["base_url"] == BASE
    assert body["key_hint"] == "abcd"
    assert body["chat_model"] == "my-model"
    assert [c["key"] for c in body["test_report"]] == ["address", "chat", "json", "tools"]
    assert KEY not in response.text
    assert KEY not in (await client.get(MODEL_URL, headers=bearer(me))).text

    async with engine.connect() as conn:
        stored = await conn.scalar(
            text("SELECT api_key_encrypted FROM user_ai_models WHERE user_id = :id"),
            {"id": me["user"]["id"]},
        )
    assert stored and KEY not in stored


async def test_the_stored_key_is_reused_only_for_the_same_address(
    client: httpx.AsyncClient, endpoint: FakeEndpoint
) -> None:
    me = await signup(client)
    await _save(client, me)
    endpoint.requests.clear()

    same = await _save(client, me, api_key=None, chat_model="my-other-model")
    assert same.status_code == 200
    assert endpoint.requests[0].headers["authorization"] == f"Bearer {KEY}"
    assert same.json()["chat_model"] == "my-other-model"

    elsewhere = await _save(client, me, api_key=None, base_url="https://other.example.org/v1")
    assert elsewhere.status_code == 422
    assert elsewhere.json()["detail"] == "Enter the API key for this address."


async def test_switching_back_deletes_the_key(
    client: httpx.AsyncClient, engine: AsyncEngine, endpoint: FakeEndpoint
) -> None:
    me = await signup(client)
    await _save(client, me)
    body = (await client.delete(MODEL_URL, headers=bearer(me))).json()
    assert body["mode"] == "shared"
    async with engine.connect() as conn:
        count = await conn.scalar(
            text("SELECT count(*) FROM user_ai_models WHERE user_id = :id"),
            {"id": me["user"]["id"]},
        )
    assert count == 0


async def test_one_users_model_is_theirs_alone(
    client: httpx.AsyncClient, endpoint: FakeEndpoint, fake_ai: FakeAI
) -> None:
    owner = await signup(client)
    other = await signup(client)
    await _save(client, owner)

    assert (await client.get(MODEL_URL, headers=bearer(other))).json()["mode"] == "shared"
    await client.delete(MODEL_URL, headers=bearer(other))
    assert (await client.get(MODEL_URL, headers=bearer(owner))).json()["mode"] == "own"

    # The other user's AI stays on the shared providers, even right after
    # the owner's request went to their endpoint.
    fake_ai.reply(
        "groq:openai/gpt-oss-20b", chat('{"trigger": "stress and anxiety", "confidence": 0.9}')
    )
    endpoint.reply('{"trigger": "loneliness and isolation", "confidence": 0.8}')
    endpoint.requests.clear()
    mine = await client.post(f"{API}/ai/triggers", headers=bearer(owner), json={"text": "x"})
    theirs = await client.post(f"{API}/ai/triggers", headers=bearer(other), json={"text": "y"})
    assert mine.json()["trigger"] == "loneliness and isolation"
    assert theirs.json()["trigger"] == "stress and anxiety"
    assert len(endpoint.bodies()) == 1
    assert fake_ai.labels() == ["groq:openai/gpt-oss-20b"]


async def test_ten_tests_an_hour(client: httpx.AsyncClient, endpoint: FakeEndpoint) -> None:
    me = await signup(client)
    for _ in range(10):
        response = await client.post(f"{MODEL_URL}/test", headers=bearer(me), json=_body())
        assert response.status_code == 200
    limited = await client.post(f"{MODEL_URL}/test", headers=bearer(me), json=_body())
    assert limited.status_code == 429
    assert limited.json()["detail"] == "That's 10 tests this hour. Try again later."
    assert (await _save(client, me)).status_code == 429


# --- routing ---------------------------------------------------------------------


async def test_features_and_logs_use_the_own_model(
    client: httpx.AsyncClient, engine: AsyncEngine, endpoint: FakeEndpoint, fake_ai: FakeAI
) -> None:
    me = await signup(client)
    await _save(client, me)
    endpoint.reply('{"trigger": "loneliness and isolation", "confidence": 0.8}')
    response = await client.post(f"{API}/ai/triggers", headers=bearer(me), json={"text": "alone"})
    assert response.json()["trigger"] == "loneliness and isolation"
    assert fake_ai.calls == []
    logs = await _logs(engine, me["user"]["id"])
    assert logs[-1]["function_name"] == "detect-triggers"
    assert logs[-1]["model_used"] == "own:my-model"
    assert all(HOST not in log["whole"] for log in logs)


async def test_the_coach_uses_the_own_model(
    client: httpx.AsyncClient, endpoint: FakeEndpoint, fake_ai: FakeAI
) -> None:
    me = await signup(client)
    await _save(client, me)
    endpoint.requests.clear()
    endpoint.reply("You're doing the work, one day at a time.")
    conversation = (await client.post(f"{API}/conversations", headers=bearer(me), json={})).json()
    response = await client.post(
        f"{API}/ai/chat",
        headers=bearer(me),
        json={"conversation_id": conversation["id"], "message": "Any tips for tonight?"},
    )
    assert response.status_code == 200, response.text
    assert response.json()["response"] == "You're doing the work, one day at a time."
    assert response.json()["agent_metrics"]["model_used"] == "own:my-model"
    assert endpoint.bodies()  # the router's call included
    assert fake_ai.calls == []


async def test_a_failing_own_model_never_falls_back(
    client: httpx.AsyncClient, endpoint: FakeEndpoint, fake_ai: FakeAI
) -> None:
    me = await signup(client)
    await _save(client, me)
    endpoint.status = 401
    fake_ai.reply(
        "groq:openai/gpt-oss-20b", chat('{"trigger": "stress and anxiety", "confidence": 0.9}')
    )
    response = await client.post(f"{API}/ai/triggers", headers=bearer(me), json={"text": "x"})
    assert response.status_code == 503
    assert "Your model didn't answer" in response.json()["detail"]
    assert "Settings → AI model" in response.json()["detail"]
    assert fake_ai.calls == []


async def test_the_own_model_routes_even_a_clear_message(
    client: httpx.AsyncClient, endpoint: FakeEndpoint, fake_ai: FakeAI
) -> None:
    """The keyword shortcut saves the shared free tier (#43). Someone's own
    model has its own quota, so it's asked, and its answer wins."""
    me = await signup(client)
    await _save(client, me)
    before = len(endpoint.bodies())
    endpoint.reply('{"route": "chat"}', "Forty-five days. Well done!")
    conversation = (await client.post(f"{API}/conversations", headers=bearer(me), json={})).json()

    response = await client.post(
        f"{API}/ai/chat",
        headers=bearer(me),
        json={"conversation_id": conversation["id"], "message": "How many days sober am I?"},
    )

    assert response.json()["agent_metrics"]["router_category"] == "chat"  # not the keywords' data
    router_call = endpoint.bodies()[before]
    assert "Classify the user's latest message" in router_call["messages"][0]["content"]
    assert fake_ai.calls == []


async def test_the_coach_says_when_the_own_model_fails(
    client: httpx.AsyncClient, endpoint: FakeEndpoint, fake_ai: FakeAI
) -> None:
    """Not the greeting the coach builds when every shared model fails: the
    user has to learn that their model didn't answer, and where to fix it."""
    me = await signup(client)
    await _save(client, me)
    endpoint.status = 401
    conversation = (await client.post(f"{API}/conversations", headers=bearer(me), json={})).json()
    response = await client.post(
        f"{API}/ai/chat",
        headers=bearer(me),
        json={"conversation_id": conversation["id"], "message": "How many days sober am I?"},
    )
    assert response.status_code == 200, response.text
    reply = response.json()["response"]
    assert reply.startswith("Your model didn't answer (HTTP 401")
    assert "Settings → AI model" in reply
    assert response.json()["agent_metrics"]["model_used"] == "fallback-static"
    assert fake_ai.calls == []


async def test_an_address_that_turns_private_is_refused_and_not_logged(
    client: httpx.AsyncClient, engine: AsyncEngine, endpoint: FakeEndpoint, fake_ai: FakeAI
) -> None:
    """The name is checked before every call, and the failure that's logged
    doesn't name the host."""
    me = await signup(client)
    await _save(client, me)
    endpoint.requests.clear()
    ADDRESSES[HOST] = ["10.0.0.7"]
    response = await client.post(f"{API}/ai/triggers", headers=bearer(me), json={"text": "x"})
    assert response.status_code == 503
    assert "private or local" in response.json()["detail"]
    assert endpoint.requests == []
    assert fake_ai.calls == []
    logs = await _logs(engine, me["user"]["id"])
    assert logs[-1]["function_name"] == "detect-triggers"
    assert all(HOST not in log["whole"] for log in logs)


async def test_an_unreadable_key_stops_the_ai(
    client: httpx.AsyncClient, endpoint: FakeEndpoint, fake_ai: FakeAI, monkeypatch
) -> None:
    """If AI_KEYS_SECRET changes, the user's AI stops with a message rather than
    quietly going to the shared providers."""
    me = await signup(client)
    await _save(client, me)
    monkeypatch.setattr(settings, "ai_keys_secret", "a-new-secret-" + "z" * 32)
    response = await client.post(f"{API}/ai/triggers", headers=bearer(me), json={"text": "x"})
    assert response.status_code == 503
    assert "Enter it again in Settings" in response.json()["detail"]
    assert fake_ai.calls == []


async def test_moderation_stays_on_the_apps_chain(
    client: httpx.AsyncClient, endpoint: FakeEndpoint, fake_ai: FakeAI, monkeypatch
) -> None:
    monkeypatch.setattr(settings, "ai_chain_moderation", SAFEGUARD)
    me = await signup(client)
    await _save(client, me)
    endpoint.requests.clear()
    fake_ai.reply(SAFEGUARD, chat('{"violation": false}'))
    response = await client.post(
        f"{API}/community/posts", headers=bearer(me), json={"message": "Day 30 today!"}
    )
    assert response.status_code in (200, 201), response.text
    assert fake_ai.labels() == [SAFEGUARD]
    assert endpoint.requests == []


async def test_voice_input_needs_a_transcription_model(
    client: httpx.AsyncClient, endpoint: FakeEndpoint, fake_ai: FakeAI
) -> None:
    me = await signup(client)
    await _save(client, me)
    files = {"file": ("a.webm", b"\x1a\x45\xdf\xa3" + b"0" * 100, "audio/webm")}
    response = await client.post(f"{API}/ai/transcribe", headers=bearer(me), files=files)
    assert response.status_code == 503
    assert "needs a transcription model" in response.json()["detail"]
    assert fake_ai.calls == []


async def test_voice_input_with_a_transcription_model(
    client: httpx.AsyncClient, engine: AsyncEngine, endpoint: FakeEndpoint, fake_ai: FakeAI
) -> None:
    me = await signup(client)
    saved = await _save(client, me, transcribe_model="my-whisper")
    assert [c["key"] for c in saved.json()["test_report"]][-1] == "transcription"
    endpoint.requests.clear()
    files = {"file": ("a.webm", b"\x1a\x45\xdf\xa3" + b"0" * 100, "audio/webm")}
    response = await client.post(f"{API}/ai/transcribe", headers=bearer(me), files=files)
    assert response.status_code == 200, response.text
    assert response.json() == {"text": "hello"}
    [request] = endpoint.requests
    assert request.url.path == "/v1/audio/transcriptions"
    assert fake_ai.calls == []
    logs = await _logs(engine, me["user"]["id"])
    assert logs[-1]["model_used"] == "own:my-whisper"


async def test_deleting_the_account_deletes_the_model(
    client: httpx.AsyncClient, engine: AsyncEngine, endpoint: FakeEndpoint
) -> None:
    me = await signup(client)
    await _save(client, me)
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM users WHERE id = :id"), {"id": me["user"]["id"]})
        count = await conn.scalar(
            text("SELECT count(*) FROM user_ai_models WHERE user_id = :id"),
            {"id": me["user"]["id"]},
        )
    assert count == 0


async def test_resetting_the_account_deletes_the_model(
    client: httpx.AsyncClient, endpoint: FakeEndpoint
) -> None:
    me = await signup(client)
    await _save(client, me)
    assert (await client.post(f"{API}/profiles/me/reset", headers=bearer(me))).status_code == 200
    assert (await client.get(MODEL_URL, headers=bearer(me))).json()["mode"] == "shared"

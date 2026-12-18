"""Bring-your-own-model test helpers: a fake OpenAI-compatible endpoint, fake
DNS answers (`ADDRESSES`) and a helper that saves a model for a user. Used by
test_own_model.py and test_scheduled_check.py; the `endpoint` fixture reaches
every test through conftest.py."""

import json
from collections.abc import Iterator

import httpx
import pytest

from app.core.config import settings
from app.services.ai import own_model
from tests.ai_fakes import FakeAI, chat

API = "/api/v1"
MODEL_URL = f"{API}/ai/model"
HOST = "models.example.org"
BASE = f"https://{HOST}/v1"
PUBLIC_IP = "93.184.216.34"
KEY = "sk-test-0123456789abcd"  # a made-up test value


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


def model_body(**overrides: object) -> dict:
    return {"base_url": BASE, "api_key": KEY, "chat_model": "my-model", **overrides}


async def save_model(client: httpx.AsyncClient, me: dict, **overrides: object) -> httpx.Response:
    """Saves an own model for this user (the connection test runs on `endpoint`)."""
    return await client.put(
        MODEL_URL,
        headers={"Authorization": f"Bearer {me['access_token']}"},
        json=model_body(**overrides),
    )

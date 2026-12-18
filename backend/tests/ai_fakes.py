"""A fake for the AI providers, so no test ever calls a real one.

`FakeAI` is an httpx transport: the gateway's calls land in `handle`, which
answers from replies scripted per `provider:model`. The `fake_ai` fixture gives
every provider a fake key, installs the transport and a fake clock, and undoes
all of it afterwards.
"""

import json
from collections.abc import Iterator
from typing import Any

import httpx
import pytest

from app.core.config import settings
from app.services import llm_gateway, moderation
from app.services.ai import own_model

HOSTS = {
    "api.groq.com": "groq",
    "generativelanguage.googleapis.com": "gemini",
    "api.sea-lion.ai": "sealion",
}


def chat(
    text: str = "ok",
    *,
    tool_calls: list[dict[str, Any]] | None = None,
    finish: str = "stop",
    prompt_tokens: int = 10,
    completion_tokens: int = 5,
) -> dict[str, Any]:
    """An OpenAI chat-completions response body."""
    message: dict[str, Any] = {"role": "assistant", "content": text}
    if tool_calls:
        message["tool_calls"] = tool_calls
    return {
        "choices": [{"index": 0, "message": message, "finish_reason": finish}],
        "usage": {"prompt_tokens": prompt_tokens, "completion_tokens": completion_tokens},
    }


def error(status: int, body: dict[str, Any] | None = None, **headers: str) -> httpx.Response:
    return httpx.Response(status, json=body or {"error": {"message": "fake"}}, headers=headers)


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now

    async def sleep(self, seconds: float) -> None:
        self.now += seconds


class FakeAI(httpx.AsyncBaseTransport):
    def __init__(self) -> None:
        self.scripts: dict[str, list[Any]] = {}
        self.models: dict[str, Any] = {}
        self.calls: list[tuple[str, dict[str, Any]]] = []

    def reply(self, label: str, *replies: Any) -> "FakeAI":
        """Queues replies for `provider:model` (`groq:audio` for transcription):
        a response body (dict), an httpx.Response, an exception to raise, or a
        function returning one of those (to move the fake clock first). The
        last one repeats."""
        self.scripts[label] = list(replies)
        return self

    def labels(self) -> list[str]:
        return [label for label, _ in self.calls]

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        provider = HOSTS[request.url.host]
        if request.method == "GET":
            listing = self.models.get(provider)
            if isinstance(listing, httpx.Response):
                return listing
            if provider == "gemini":
                body = {"models": [{"name": f"models/{m}"} for m in listing or []]}
            else:
                body = {"data": [{"id": m} for m in listing or []]}
            return httpx.Response(200, json=body)

        await request.aread()
        if request.url.path.endswith("/audio/transcriptions"):
            label, body = f"{provider}:audio", {"bytes": len(request.content)}
        else:
            body = json.loads(request.content)
            label = f"{provider}:{body['model']}"
        self.calls.append((label, body))
        queue = self.scripts.get(label)
        if not queue:
            return error(500, {"error": {"message": f"unscripted {label}"}})
        item = queue.pop(0) if len(queue) > 1 else queue[0]
        if callable(item):
            item = item()
        if isinstance(item, Exception):
            raise item
        if isinstance(item, httpx.Response):
            return item
        return httpx.Response(200, json=item)


@pytest.fixture
def fake_ai(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeAI]:
    fake = FakeAI()
    clock = FakeClock()
    for key in ("groq_api_key", "google_api_key", "sealion_api_key"):
        monkeypatch.setattr(settings, key, "test-key")
    monkeypatch.setattr(llm_gateway, "_clock", clock)
    monkeypatch.setattr(llm_gateway, "_sleep", clock.sleep)
    llm_gateway.reset_state()
    llm_gateway.set_transport(fake)
    # No own-model sender unless a test installs one (tests/test_own_model.py
    # puts the real one back with a fake endpoint).
    llm_gateway.register_own_model_sender(None)
    llm_gateway.register_own_transcriber(None)
    moderation.clear_cache()
    fake.clock = clock  # type: ignore[attr-defined]
    try:
        yield fake
    finally:
        llm_gateway.set_transport(None)
        llm_gateway.reset_state()
        llm_gateway.use_own_model(None)
        own_model.register()  # the real senders, as the app has them
        moderation.clear_cache()

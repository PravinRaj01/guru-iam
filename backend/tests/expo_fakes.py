"""A fake Expo push service for every test (conftest.py uses `expo`
automatically), so no test ever reaches exp.host. It answers each message with
an `ok` ticket unless told otherwise, and serves the receipts it's given."""

import json
import uuid
from collections.abc import Iterator
from typing import Any

import httpx
import pytest

from app.services import expo_push


def token(name: str | None = None) -> str:
    return f"ExponentPushToken[{name or uuid.uuid4().hex[:22]}]"


class FakeExpo(httpx.AsyncBaseTransport):
    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.statuses: list[int] = []  # whole-request answers to give first, in order
        self.errors: dict[str, str] = {}  # by token: the ticket error to answer with
        self.receipts: dict[str, dict[str, Any]] = {}  # by ticket id
        self.ticket_ids: list[str] = []  # every ok ticket handed out

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        await request.aread()
        self.requests.append(request)
        if self.statuses:
            return httpx.Response(self.statuses.pop(0))
        body = json.loads(request.content)
        if str(request.url) == expo_push.RECEIPTS_URL:
            found = {i: self.receipts[i] for i in body["ids"] if i in self.receipts}
            return httpx.Response(200, json={"data": found})
        tickets = []
        for message in body:
            error = self.errors.get(message["to"])
            if error:
                tickets.append({"status": "error", "message": error, "details": {"error": error}})
            else:
                ticket_id = str(uuid.uuid4())
                self.ticket_ids.append(ticket_id)
                tickets.append({"status": "ok", "id": ticket_id})
        return httpx.Response(200, json={"data": tickets})

    def sent(self) -> list[dict[str, Any]]:
        """Every message handed to the send endpoint, in order."""
        return [
            message
            for r in self.requests
            if str(r.url) == expo_push.SEND_URL and r.content.startswith(b"[")
            for message in json.loads(r.content)
        ]

    def received(self, push_token: str) -> list[dict[str, Any]]:
        return [m for m in self.sent() if m["to"] == push_token]


@pytest.fixture(autouse=True)
def expo(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeExpo]:
    fake = FakeExpo()
    expo_push.set_transport(fake)

    async def no_wait(_seconds: float) -> None:
        return None

    monkeypatch.setattr(expo_push, "_sleep", no_wait)
    yield fake
    expo_push.set_transport(None)

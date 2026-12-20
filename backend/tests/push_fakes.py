"""Web push test helpers: a browser that subscribes and decrypts, a fake push
service, and a VAPID key pair. Used by the push and cron tests; the
`vapid` and `service` fixtures reach every test through conftest.py."""

import base64
import json
import os
import uuid
from collections.abc import Iterator
from typing import Any

import http_ece
import httpx
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from app.core.config import settings
from app.services import push

API = "/api/v1"
FCM = "https://fcm.googleapis.com/fcm/send/abc123"
MOZILLA = "https://updates.push.services.mozilla.com/wpush/v2/xyz"


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def point(key: ec.EllipticCurvePrivateKey) -> bytes:
    return key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)


class Browser:
    """A subscriber: the keys a browser makes when it subscribes."""

    def __init__(self, endpoint: str = FCM) -> None:
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.auth = os.urandom(16)
        self.endpoint = endpoint

    @classmethod
    def unique(cls) -> "Browser":
        """One with its own endpoint, to tell its messages from others'."""
        return cls(f"https://fcm.googleapis.com/fcm/send/{uuid.uuid4().hex}")

    def subscription(self) -> dict[str, Any]:
        return {
            "endpoint": self.endpoint,
            "keys": {"p256dh": b64url(point(self.key)), "auth": b64url(self.auth)},
        }

    def read(self, body: bytes) -> dict[str, Any]:
        plain = http_ece.decrypt(
            body, private_key=self.key, auth_secret=self.auth, version="aes128gcm"
        )
        return json.loads(plain)


class FakePushService(httpx.AsyncBaseTransport):
    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.status = 201
        self.statuses: dict[str, int] = {}  # by endpoint, over `status`

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        await request.aread()
        self.requests.append(request)
        return httpx.Response(self.statuses.get(str(request.url), self.status))

    def received(self, browser: Browser) -> list[dict[str, Any]]:
        """The messages this browser got, decrypted."""
        return [browser.read(r.content) for r in self.requests if str(r.url) == browser.endpoint]


@pytest.fixture
def vapid(monkeypatch: pytest.MonkeyPatch) -> ec.EllipticCurvePrivateKey:
    key = ec.generate_private_key(ec.SECP256R1())
    monkeypatch.setattr(settings, "vapid_public_key", b64url(point(key)))
    monkeypatch.setattr(
        settings, "vapid_private_key", b64url(key.private_numbers().private_value.to_bytes(32))
    )
    monkeypatch.setattr(settings, "vapid_subject", "https://example.org")
    return key


@pytest.fixture
def service() -> Iterator[FakePushService]:
    fake = FakePushService()
    push.set_transport(fake)
    yield fake
    push.set_transport(None)


async def subscribe(
    client: httpx.AsyncClient, me: dict, browser: Browser, *, discreet: bool = False
) -> None:
    """Turns on push for `me` in `browser`. Most tests check what a message
    says, so this also turns discreet notifications off (they're on by
    default, #76); pass discreet=True to keep them on."""
    headers = {"Authorization": f"Bearer {me['access_token']}"}
    response = await client.post(
        f"{API}/push/subscriptions", headers=headers, json=browser.subscription()
    )
    assert response.status_code == 204, response.text
    if not discreet:
        profile = (await client.get(f"{API}/profiles/me", headers=headers)).json()
        prefs = {**(profile["notification_preferences"] or {}), "discreet_notifications": False}
        response = await client.patch(
            f"{API}/profiles/me", headers=headers, json={"notification_preferences": prefs}
        )
        assert response.status_code == 200, response.text

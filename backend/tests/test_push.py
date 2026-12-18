"""/push and services/push.py: a user's own subscription, and messages a
browser can actually read. Push services are faked; the encryption is checked
by decrypting with the subscriber's key, as a browser would."""

import base64
import json
import os
from collections.abc import Iterator
from typing import Any

import http_ece
import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.api.routers import push as push_routes
from app.core.config import settings
from app.services import push
from tests.conftest import bearer, signup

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

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        await request.aread()
        self.requests.append(request)
        return httpx.Response(self.status)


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


async def subscribed(client: httpx.AsyncClient, browser: Browser) -> dict:
    me = await signup(client)
    response = await client.post(
        f"{API}/push/subscriptions", headers=bearer(me), json=browser.subscription()
    )
    assert response.status_code == 204
    return me


async def subscriptions(engine: AsyncEngine, me: dict) -> list[dict]:
    async with engine.connect() as conn:
        rows = await conn.execute(
            text("SELECT * FROM push_subscriptions WHERE user_id = :u"), {"u": me["user"]["id"]}
        )
        return [dict(r._mapping) for r in rows]


# --- the key ---------------------------------------------------------------------


async def test_vapid_key_is_public(client: httpx.AsyncClient, vapid) -> None:
    response = await client.get(f"{API}/push/vapid-key")
    assert response.status_code == 200
    assert response.json() == {"vapidPublicKey": settings.vapid_public_key}


async def test_no_keys_means_no_push(client: httpx.AsyncClient) -> None:
    assert (await client.get(f"{API}/push/vapid-key")).status_code == 503


# --- subscriptions -----------------------------------------------------------------


async def test_subscribing_needs_sign_in(client: httpx.AsyncClient, vapid) -> None:
    response = await client.post(f"{API}/push/subscriptions", json=Browser().subscription())
    assert response.status_code == 401


@pytest.mark.parametrize(
    "endpoint",
    [
        "http://fcm.googleapis.com/fcm/send/x",  # not https
        "https://localhost/push",
        "https://169.254.169.254/latest/meta-data",
        "https://fcm.googleapis.com.evil.example/x",
        "https://fcm.googleapis.com:8443/x",
        "https://user@fcm.googleapis.com/x",
    ],
)
async def test_only_push_services_are_accepted(
    client: httpx.AsyncClient, vapid, endpoint: str
) -> None:
    me = await signup(client)
    body = Browser(endpoint).subscription()
    response = await client.post(f"{API}/push/subscriptions", headers=bearer(me), json=body)
    assert response.status_code == 422


@pytest.mark.parametrize(
    "keys",
    [
        {"p256dh": b64url(b"\x04" + os.urandom(64)), "auth": b64url(os.urandom(16))},  # off-curve
        {"p256dh": "not base64!", "auth": b64url(os.urandom(16))},
        {"auth": b64url(os.urandom(8))},
    ],
)
async def test_keys_must_be_a_browsers(client: httpx.AsyncClient, vapid, keys: dict) -> None:
    me = await signup(client)
    body = Browser().subscription()
    body["keys"] = {**body["keys"], **keys}
    response = await client.post(f"{API}/push/subscriptions", headers=bearer(me), json=body)
    assert response.status_code == 422


@pytest.mark.parametrize(
    "endpoint",
    [
        FCM,
        MOZILLA,
        "https://wns2-par02p.notify.windows.com/w/?token=abc",
        "https://web.push.apple.com/QGuQyavXutnMH",
    ],
)
def test_known_push_services(endpoint: str) -> None:
    assert push.allowed_endpoint(endpoint)


async def test_a_newer_browser_replaces_the_older_one(
    client: httpx.AsyncClient, engine: AsyncEngine, vapid
) -> None:
    me = await subscribed(client, Browser())
    newer = Browser(MOZILLA)
    await client.post(f"{API}/push/subscriptions", headers=bearer(me), json=newer.subscription())

    [row] = await subscriptions(engine, me)
    assert row["endpoint"] == MOZILLA
    assert row["p256dh"] == newer.subscription()["keys"]["p256dh"]


async def test_unsubscribing_removes_only_your_own(
    client: httpx.AsyncClient, engine: AsyncEngine, vapid
) -> None:
    alice = await subscribed(client, Browser())
    bob = await subscribed(client, Browser())

    response = await client.delete(f"{API}/push/subscriptions", headers=bearer(alice))

    assert response.status_code == 204
    assert await subscriptions(engine, alice) == []
    assert len(await subscriptions(engine, bob)) == 1


# --- sending ------------------------------------------------------------------------


async def test_a_test_push_reaches_your_own_browser_readable(
    client: httpx.AsyncClient, vapid: ec.EllipticCurvePrivateKey, service: FakePushService
) -> None:
    browser = Browser()
    me = await subscribed(client, browser)
    other = await subscribed(client, Browser(MOZILLA))

    # A user_id in the body is ignored: the old function sent to anyone.
    body = {"user_id": other["user"]["id"]}
    response = await client.post(f"{API}/push/test", headers=bearer(me), json=body)

    assert response.status_code == 200
    assert response.json() == {"success": True, "message": "Notification sent"}
    [sent] = service.requests
    assert str(sent.url) == FCM
    assert sent.headers["Content-Encoding"] == "aes128gcm"
    assert int(sent.headers["TTL"]) > 0

    message = browser.read(sent.content)
    assert message["title"] == "🎉 Test notification"
    assert message["url"] == "/settings"

    # The push service can check who sent it.
    scheme, params = sent.headers["Authorization"].split(" ", 1)
    fields = dict(part.split("=", 1) for part in params.split(", "))
    assert scheme == "vapid" and fields["k"] == settings.vapid_public_key
    claims = jwt.decode(
        fields["t"], vapid.public_key(), algorithms=["ES256"], audience="https://fcm.googleapis.com"
    )
    assert claims["sub"] == "https://example.org"


async def test_a_gone_subscription_is_deleted(
    client: httpx.AsyncClient, engine: AsyncEngine, vapid, service: FakePushService
) -> None:
    me = await subscribed(client, Browser())
    service.status = 410

    response = await client.post(f"{API}/push/test", headers=bearer(me), json={})

    assert response.status_code == 410
    assert await subscriptions(engine, me) == []


async def test_a_refused_push_keeps_the_subscription(
    client: httpx.AsyncClient, engine: AsyncEngine, vapid, service: FakePushService
) -> None:
    me = await subscribed(client, Browser())
    service.status = 503

    response = await client.post(f"{API}/push/test", headers=bearer(me), json={})

    assert response.status_code == 502
    assert len(await subscriptions(engine, me)) == 1


async def test_a_test_push_needs_a_subscription(
    client: httpx.AsyncClient, vapid, service: FakePushService
) -> None:
    me = await signup(client)
    response = await client.post(f"{API}/push/test", headers=bearer(me), json={})
    assert response.status_code == 404
    assert service.requests == []


async def test_a_delayed_test_waits_30_seconds(
    client: httpx.AsyncClient,
    engine: AsyncEngine,
    vapid,
    service: FakePushService,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    waits: list[float] = []
    held: list[int] = []

    async def no_wait(seconds: float) -> None:
        waits.append(seconds)
        # Signing in read the user through the request's session: that
        # transaction must be over, not hold a connection for 30 s.
        async with engine.connect() as conn:
            held.append(
                await conn.scalar(
                    text(
                        "SELECT count(*) FROM pg_stat_activity"
                        " WHERE datname = current_database() AND state = 'idle in transaction'"
                    )
                )
            )

    monkeypatch.setattr(push_routes, "_sleep", no_wait)
    browser = Browser()
    me = await subscribed(client, browser)

    response = await client.post(f"{API}/push/test", headers=bearer(me), json={"delay_seconds": 30})

    assert response.status_code == 200
    assert waits == [30]
    assert held == [0]
    assert "30 s after you asked" in browser.read(service.requests[0].content)["body"]
    # Longer waits don't fit in Vercel's 60 s limit.
    response = await client.post(f"{API}/push/test", headers=bearer(me), json={"delay_seconds": 60})
    assert response.status_code == 422


# --- the key generator ----------------------------------------------------------------


def test_the_generator_adds_a_working_pair_once(tmp_path) -> None:
    import subprocess
    import sys
    from pathlib import Path

    script = Path(__file__).parent.parent / "scripts" / "generate_vapid_keys.py"
    env = tmp_path / ".env"
    env.write_text("JWT_SECRET=keep-me\nVAPID_PUBLIC_KEY=\n", encoding="utf-8")

    def run() -> subprocess.CompletedProcess[str]:
        args = [sys.executable, str(script), "--env", str(env), "--subject", "https://e.org"]
        return subprocess.run(args, capture_output=True, text=True, check=False)

    first = run()
    assert first.returncode == 0, first.stderr
    values = dict(line.split("=", 1) for line in env.read_text(encoding="utf-8").splitlines())
    assert values["JWT_SECRET"] == "keep-me"
    assert values["VAPID_SUBJECT"] == "https://e.org"
    assert values["VAPID_PRIVATE_KEY"] not in first.stdout  # never printed
    secret = int.from_bytes(push.b64url_decode(values["VAPID_PRIVATE_KEY"]), "big")
    public = point(ec.derive_private_key(secret, ec.SECP256R1()))
    assert b64url(public) == values["VAPID_PUBLIC_KEY"]

    second = run()
    assert second.returncode == 1  # a new pair would stop every subscription
    again = dict(line.split("=", 1) for line in env.read_text(encoding="utf-8").splitlines())
    assert again == values

"""Web push (MIGRATION_PLAN.md §8): replaces the Edge Functions' hand-written
sender in `supabase/functions/_shared/web-push.ts`.

A message is encrypted for the subscriber (aes128gcm, RFC 8291) with
`http_ece`, Mozilla's reference implementation, and signed for the push
service (VAPID, RFC 8292) with PyJWT. It goes out through httpx, so the
sending is async and the tests can swap the transport.

Push services answer 201 when they accept a message. 404 and 410 mean the
subscription is gone (the user turned notifications off, or the browser
dropped it); `deliver` deletes it then, as the old functions did.
"""

import base64
import json
import os
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

import http_ece
import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.notifications import PushSubscription
from app.services import push_text

# How long a push service keeps a message for an offline device.
TTL_SECONDS = 24 * 60 * 60
# The VAPID token's lifetime; push services accept up to 24 hours.
TOKEN_SECONDS = 12 * 60 * 60
TIMEOUT_SECONDS = 10.0
ICON = "/pwa-192x192.png"

# The browser hands over the endpoint, and the server then POSTs to it, so
# only the push services' own hosts are accepted: otherwise anyone could make
# the server call an internal address. Chrome, Edge (and Opera, Brave and
# Samsung Internet through FCM), Firefox and Safari.
PUSH_HOSTS = (
    "fcm.googleapis.com",
    "android.googleapis.com",
    "updates.push.services.mozilla.com",
    "web.push.apple.com",
)
PUSH_HOST_SUFFIXES = (".notify.windows.com", ".push.apple.com", ".push.services.mozilla.com")

_transport: httpx.AsyncBaseTransport | None = None


def set_transport(transport: httpx.AsyncBaseTransport | None) -> None:
    """Tests route every push through a fake transport."""
    global _transport
    _transport = transport


def b64url_decode(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def configured() -> bool:
    return bool(settings.vapid_public_key and settings.vapid_private_key and settings.vapid_subject)


def allowed_endpoint(endpoint: str) -> bool:
    parts = urlsplit(endpoint)
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or parts.port not in (None, 443) or parts.username:
        return False
    return host in PUSH_HOSTS or host.endswith(PUSH_HOST_SUFFIXES)


def _signing_key() -> ec.EllipticCurvePrivateKey:
    secret = int.from_bytes(b64url_decode(settings.vapid_private_key), "big")
    return ec.derive_private_key(secret, ec.SECP256R1())


def vapid_authorization(endpoint: str, now: float) -> str:
    parts = urlsplit(endpoint)
    claims = {
        "aud": f"{parts.scheme}://{parts.netloc}",
        "exp": int(now) + TOKEN_SECONDS,
        "sub": settings.vapid_subject,
    }
    token = jwt.encode(claims, _signing_key(), algorithm="ES256")
    return f"vapid t={token}, k={settings.vapid_public_key}"


def encrypt(payload: bytes, p256dh: str, auth: str) -> bytes:
    """aes128gcm for one subscriber, with a fresh sender key and salt."""
    return http_ece.encrypt(
        payload,
        salt=os.urandom(16),
        private_key=ec.generate_private_key(ec.SECP256R1()),
        dh=b64url_decode(p256dh),
        auth_secret=b64url_decode(auth),
        version="aes128gcm",
    )


def notification(
    title: str,
    body: str,
    url: str = "/",
    data: dict[str, Any] | None = None,
    *,
    lang: str = "en",
) -> dict[str, Any]:
    """The payload public/sw-push.js reads: it shows title and body, and
    opens `url` when the notification is tapped. `lang` picks the discreet
    wording; the service worker ignores it."""
    return {
        "title": title,
        "body": body,
        "icon": ICON,
        "badge": ICON,
        "url": url,
        "data": data or {},
        "lang": push_text.language(lang),
        "timestamp": int(time.time() * 1000),
    }


# What a discreet push says on the lock screen (#76), in the member's
# language (#197). The link and data stay, so a tap still opens the right
# page, where the full text is.
DISCREET_TITLE, DISCREET_BODY = push_text.DISCREET["en"]


def discreet(preferences: Any) -> bool:
    """Settings → Notifications → Discreet notifications, from
    `profiles.notification_preferences`. On unless the user turned it off."""
    prefs = preferences if isinstance(preferences, dict) else {}  # JSONB: could be anything
    return prefs.get("discreet_notifications") is not False


def lock_screen(message: dict[str, Any], *, discreet: bool) -> dict[str, Any]:
    """The message as the lock screen shows it: browsers and phones alike."""
    if not discreet:
        return message
    title, body = push_text.DISCREET[push_text.language(message.get("lang"))]
    return {**message, "title": title, "body": body}


@dataclass(frozen=True)
class PushResult:
    status: int  # 0: the push service couldn't be reached
    sent: bool
    gone: bool  # the subscription no longer exists


async def send(
    subscription: PushSubscription, message: dict[str, Any], *, discreet: bool
) -> PushResult:
    """Every push goes through here. `discreet` has no default, so each
    caller passes the recipient's setting (`push.discreet(prefs)`) and a new
    kind of notification can't leave it out."""
    if not configured():
        raise RuntimeError("Web push isn't configured (VAPID_* settings).")
    if not allowed_endpoint(subscription.endpoint):
        return PushResult(0, sent=False, gone=True)
    message = lock_screen(message, discreet=discreet)
    body = encrypt(json.dumps(message).encode(), subscription.p256dh, subscription.auth)
    headers = {
        "Authorization": vapid_authorization(subscription.endpoint, time.time()),
        "TTL": str(TTL_SECONDS),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "Urgency": "normal",
    }
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS, transport=_transport) as client:
            response = await client.post(subscription.endpoint, content=body, headers=headers)
    except httpx.HTTPError:
        return PushResult(0, sent=False, gone=False)
    status = response.status_code
    return PushResult(status, sent=200 <= status < 300, gone=status in (404, 410))


async def deliver(
    db: AsyncSession, subscription: PushSubscription, message: dict[str, Any], *, discreet: bool
) -> PushResult:
    """Sends, and deletes the subscription when the push service says it's
    gone. The caller commits."""
    result = await send(subscription, message, discreet=discreet)
    if result.gone:
        await db.delete(subscription)
    return result

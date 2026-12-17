"""A user's own model endpoint, "bring your own model" (AI_PLAN.md §6a),
ported from Synapsed's `ai_pipeline/own_model.py` and set per user.

While a user has one, all of their AI goes to it and nowhere else: the coach
(router included), the small features, the proactive check and, when they set
a transcription model, voice input. There is no fallback to the shared
providers; the point is that their text never reaches them. Layer 0 crisis
detection uses no model, and community moderation stays on the app's chain.

The model is held in the gateway's context variable. Every AI route sets it
through `use_for` (app/api/deps.py), and #9's cron sets it per user.

Before every call the address is checked again: https only, no credentials in
it, and every address its name resolves to must be public. The connection then
goes to the address that was checked, never to a second DNS answer (Synapsed
#343), so a name that changes its answer can't reach a private network.
"""

import asyncio
import base64
import hashlib
import ipaddress
import socket
import uuid
from urllib.parse import urlparse, urlunparse

import httpx
from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.ai import UserAIModel
from app.services import llm_gateway
from app.services.llm_gateway import EndpointRefused, OwnModel

NOT_AVAILABLE = "Own models aren't set up on this server."
UNREADABLE_KEY = (
    "The key for your model couldn't be read. Enter it again in Settings → AI model, "
    "or switch back to the shared models."
)


class OwnModelError(EndpointRefused):
    """Why the user's own model can't be used, in words fit to show them."""

    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.message, self.status = message, status


# --- the address -----------------------------------------------------------------


def normalize_url(url: str) -> str:
    """`https://host/v1`: no trailing slash, and without `/chat/completions`
    when someone pastes the full endpoint."""
    url = url.strip().rstrip("/")
    for suffix in ("/chat/completions", "/audio/transcriptions"):
        if url.endswith(suffix):
            url = url[: -len(suffix)]
    return url


async def _resolve(host: str, port: int) -> list[str]:
    """Every address `host` resolves to. A seam for tests."""
    infos = await asyncio.get_running_loop().getaddrinfo(host, port, proto=socket.IPPROTO_TCP)
    return [info[4][0] for info in infos]


# IPv6 forms that carry an IPv4 address in their last 32 bits: NAT64 and the old
# IPv4-compatible form. `is_global` judges the wrapper, not the address inside.
_WRAPS_IPV4 = (ipaddress.ip_network("64:ff9b::/96"), ipaddress.ip_network("::/96"))


def _public(address: str) -> bool:
    try:
        ip = ipaddress.ip_address(address.split("%")[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and any(ip in net for net in _WRAPS_IPV4):
        return ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF).is_global
    return ip.is_global


async def check_endpoint(url: str) -> str:
    """Refuses anything but an https address whose name resolves only to public
    addresses, so a user can't make the server call localhost, a private
    network or a cloud metadata address. Returns the address to connect to.

    The messages leave the host out: at call time they become the failure's
    detail, which is logged, and logs never record the address."""
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise OwnModelError("The address must start with https://.")
    if parsed.username or parsed.password:
        raise OwnModelError("Put the key in the key box, not in the address.")
    try:
        addresses = await _resolve(parsed.hostname, parsed.port or 443)
    except (OSError, UnicodeError) as exc:
        raise OwnModelError("The address couldn't be found.") from exc
    if not addresses or not all(_public(a) for a in addresses):
        raise OwnModelError(
            "The address is private or local. iam-sober can only call endpoints on the "
            "public internet."
        )
    return addresses[0]


# --- calls -----------------------------------------------------------------------

MAX_RESPONSE = 2 * 1024 * 1024  # far above any chat or transcription answer
TOO_LARGE = "The answer was larger than 2 MB, so it was stopped."

_transport: httpx.AsyncBaseTransport | None = None


def set_transport(transport: httpx.AsyncBaseTransport | None) -> None:
    """Tests answer the user's endpoint with a fake transport."""
    global _transport
    _transport = transport


async def post(
    url: str,
    api_key: str,
    *,
    time_limit: float,
    json: dict | None = None,
    files: dict | None = None,
    data: dict | None = None,
) -> httpx.Response:
    """POSTs to the user's endpoint at the address `check_endpoint` approved.
    TLS (SNI and the certificate check) and the Host header still use the name,
    so the endpoint needs a certificate for it as before. Redirects aren't
    followed: one could point anywhere. The answer is read up to MAX_RESPONSE
    bytes, so an endpoint can't fill the server's memory."""
    address = await check_endpoint(url)
    parsed = urlparse(url)
    netloc = f"[{address}]" if ":" in address else address
    if parsed.port:
        netloc += f":{parsed.port}"
    pinned = urlunparse(parsed._replace(netloc=netloc))
    async with (
        httpx.AsyncClient(
            timeout=httpx.Timeout(time_limit, connect=min(10.0, time_limit)),
            transport=_transport,
            follow_redirects=False,
        ) as client,
        client.stream(
            "POST",
            pinned,
            json=json,
            files=files,
            data=data,
            headers={"Authorization": f"Bearer {api_key}", "Host": parsed.netloc},
            extensions={"sni_hostname": parsed.hostname},
        ) as response,
    ):
        body = bytearray()
        async for chunk in response.aiter_bytes():
            body += chunk
            if len(body) > MAX_RESPONSE:
                raise OwnModelError(TOO_LARGE)
    # Already decoded, so the encoding headers go.
    headers = [
        (k, v)
        for k, v in response.headers.multi_items()
        if k.lower() not in ("content-encoding", "content-length", "transfer-encoding")
    ]
    return httpx.Response(
        response.status_code, headers=headers, content=bytes(body), request=response.request
    )


async def send_chat(model: OwnModel, body: dict, time_limit: float) -> httpx.Response:
    return await post(
        f"{model.base_url}/chat/completions", model.api_key, json=body, time_limit=time_limit
    )


async def send_transcription(
    model: OwnModel, audio: bytes, filename: str, content_type: str, time_limit: float
) -> httpx.Response:
    return await post(
        f"{model.base_url}/audio/transcriptions",
        model.api_key,
        files={"file": (filename, audio, content_type)},
        data={"model": model.transcribe_model or "", "response_format": "json"},
        time_limit=time_limit,
    )


def register() -> None:
    """Lets the gateway reach users' endpoints (done on import)."""
    llm_gateway.register_own_model_sender(send_chat)
    llm_gateway.register_own_transcriber(send_transcription)


register()


# --- the stored key ----------------------------------------------------------------


def available() -> bool:
    return bool(settings.ai_keys_secret)


def _fernet() -> Fernet:
    if not settings.ai_keys_secret:
        raise OwnModelError(NOT_AVAILABLE, 503)
    # Any long random string works as the secret: it's hashed into a Fernet key.
    digest = hashlib.sha256(settings.ai_keys_secret.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt(api_key: str) -> str:
    return _fernet().encrypt(api_key.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as exc:
        raise OwnModelError(UNREADABLE_KEY, 503) from exc


def key_hint(api_key: str) -> str:
    """The last four characters, shown in Settings; nothing for a short key."""
    return api_key[-4:] if len(api_key) >= 12 else ""


# --- per request -------------------------------------------------------------------


def from_row(row: UserAIModel) -> OwnModel:
    return OwnModel(
        base_url=row.base_url,
        api_key=decrypt(row.api_key_encrypted),
        chat_model=row.chat_model,
        json_mode=row.json_mode,
        transcribe_model=row.transcribe_model,
    )


async def use_for(db: AsyncSession, user_id: uuid.UUID) -> OwnModel | None:
    """Looks up the user's own model and uses it for the rest of this request
    (None: the shared providers). Raises OwnModelError when the stored key
    can't be read: falling back to the shared providers would send their text
    where they said it shouldn't go."""
    row = await db.get(UserAIModel, user_id)
    model = from_row(row) if row is not None else None
    llm_gateway.use_own_model(model)
    return model

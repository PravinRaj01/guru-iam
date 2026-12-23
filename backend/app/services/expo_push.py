"""Phones (MOBILE_PLAN.md §6 B1): pushes through the Expo push service, which
hands them to Google (FCM) or Apple (APNs).

A message goes out in batches of up to 100. Expo answers with one ticket per
message, in order: `ok` with an id, or an error. `DeviceNotRegistered` means
the phone is gone (the app was removed, or notifications turned off), so the
caller drops it. Later, /cron/cleanup reads the receipts for the ticket ids:
Google and Apple sometimes only say a phone is gone there.

429 and 5xx answers, and a service that can't be reached, are retried with
backoff. Everything goes through httpx, so the tests can swap the transport.
"""

import asyncio
import logging
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

import httpx

from app.core.config import settings
from app.services import push

logger = logging.getLogger(__name__)

SEND_URL = "https://exp.host/--/api/v2/push/send"
RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts"
BATCH = 100  # Expo's limit per send request
RECEIPT_BATCH = 1000  # and per receipts request
TRIES = 3
BACKOFF_SECONDS = 1.0  # then 2 s
TIMEOUT_SECONDS = 10.0
GONE = "DeviceNotRegistered"

# What the app's getExpoPushTokenAsync returns. Anything else is refused, so
# the server only ever sends Expo what Expo issued.
TOKEN = re.compile(r"Expo(nent)?PushToken\[[A-Za-z0-9_\-]{8,190}\]")

# The Android channel each kind of message shows in, so a member can mute
# one kind in the phone's settings. The app creates the same channels; Expo
# drops a message for a channel the phone doesn't have.
CHANNELS = {
    "daily_reminder": "reminders",
    "weekly_report": "reminders",
    "milestone_alert": "milestones",
    "proactive_intervention": "coach",
    "coach_check_in": "coach",
    "community": "community",
}
DEFAULT_CHANNEL = "reminders"

_transport: httpx.AsyncBaseTransport | None = None
_sleep = asyncio.sleep  # tests replace it


def set_transport(transport: httpx.AsyncBaseTransport | None) -> None:
    """Tests route every request through a fake Expo."""
    global _transport
    _transport = transport


def valid_token(token: str) -> bool:
    return TOKEN.fullmatch(token) is not None


def channel(message: dict[str, Any]) -> str:
    kind = (message.get("data") or {}).get("type")
    return CHANNELS.get(kind, DEFAULT_CHANNEL)


def payload(token: str, message: dict[str, Any], *, discreet: bool) -> dict[str, Any]:
    """An Expo message from the same dict the web gets (push.notification).
    The app opens `data.url` on a tap, as the service worker opens `url`.
    `discreet` has no default, as in push.send."""
    shown = push.lock_screen(message, discreet=discreet)
    return {
        "to": token,
        "title": shown["title"],
        "body": shown["body"],
        "data": {**(message.get("data") or {}), "url": message.get("url", "/")},
        "sound": "default",
        "channelId": channel(message),
        "ttl": push.TTL_SECONDS,
        # Reminders go out at the time the member chose; normal priority can
        # wait until a sleeping phone wakes.
        "priority": "high",
    }


@dataclass(frozen=True)
class Ticket:
    sent: bool
    gone: bool = False  # the phone can't receive pushes any more
    id: str | None = None  # for the receipt
    error: str | None = None


def _headers() -> dict[str, str]:
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    if settings.expo_access_token:
        headers["Authorization"] = f"Bearer {settings.expo_access_token}"
    return headers


async def _post(client: httpx.AsyncClient, url: str, body: Any) -> httpx.Response | None:
    """Retries what may work a moment later. None: Expo couldn't be reached."""
    response: httpx.Response | None = None
    for attempt in range(TRIES):
        try:
            response = await client.post(url, json=body, headers=_headers())
        except httpx.HTTPError:
            response = None
        if response is not None and response.status_code != 429 and response.status_code < 500:
            return response
        if attempt < TRIES - 1:
            await _sleep(BACKOFF_SECONDS * 2**attempt)
    return response


def _tickets(response: httpx.Response | None, count: int) -> list[Ticket]:
    if response is None or response.status_code != 200:
        status = "unreachable" if response is None else f"HTTP {response.status_code}"
        logger.warning("Expo refused a batch of %d pushes: %s", count, status)
        return [Ticket(sent=False, error=status)] * count
    try:
        data = response.json().get("data")
    except (ValueError, AttributeError):
        data = None
    if not isinstance(data, list) or len(data) != count:
        logger.warning("Expo answered a batch of %d pushes with something unexpected", count)
        return [Ticket(sent=False, error="unexpected answer")] * count
    tickets = []
    for item in data:
        item = item if isinstance(item, dict) else {}
        if item.get("status") == "ok":
            tickets.append(Ticket(sent=True, id=item.get("id")))
            continue
        error = (item.get("details") or {}).get("error") or "error"
        tickets.append(Ticket(sent=False, gone=error == GONE, error=error))
    return tickets


async def send(messages: Sequence[dict[str, Any]]) -> list[Ticket]:
    """One ticket per message, in the same order."""
    tickets: list[Ticket] = []
    if not messages:
        return tickets
    async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS, transport=_transport) as client:
        for start in range(0, len(messages), BATCH):
            chunk = list(messages[start : start + BATCH])
            tickets.extend(_tickets(await _post(client, SEND_URL, chunk), len(chunk)))
    return tickets


async def receipts(ids: Sequence[str]) -> dict[str, dict[str, Any]]:
    """The receipts Expo has for these ticket ids. A ticket with no receipt
    yet, or a request that failed, is simply missing."""
    found: dict[str, dict[str, Any]] = {}
    if not ids:
        return found
    async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS, transport=_transport) as client:
        for start in range(0, len(ids), RECEIPT_BATCH):
            chunk = list(ids[start : start + RECEIPT_BATCH])
            response = await _post(client, RECEIPTS_URL, {"ids": chunk})
            if response is None or response.status_code != 200:
                logger.warning("Expo receipts unavailable for %d tickets", len(chunk))
                continue
            try:
                data = response.json().get("data")
            except (ValueError, AttributeError):
                data = None
            if isinstance(data, dict):
                found.update({k: v for k, v in data.items() if isinstance(v, dict)})
    return found


def receipt_gone(receipt: dict[str, Any]) -> bool:
    return receipt.get("status") == "error" and (receipt.get("details") or {}).get("error") == GONE

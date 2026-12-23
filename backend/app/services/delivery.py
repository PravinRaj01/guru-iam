"""Every push to a member goes out here (MOBILE_PLAN.md §6 B1): to their
browser's web push subscription and to each of their phones, with the same
words and link, and the discreet lock-screen text on all of them.

`send` does the sending and holds no database connection while it waits;
`record` then removes what came back gone and keeps the phones' ticket ids for
the receipt check in /cron/cleanup. The caller commits.
"""

import asyncio
import logging
import uuid
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.notifications import PushDevice, PushSubscription, PushTicket
from app.models.profile import Profile
from app.services import expo_push, push

logger = logging.getLogger(__name__)

WEB_AT_ONCE = 10
# Expo suggests reading receipts 15 minutes after sending; it keeps them a day.
RECEIPT_AFTER = timedelta(minutes=15)
KEEP_TICKETS = timedelta(days=1)


@dataclass
class Recipient:
    user_id: uuid.UUID
    discreet: bool
    subscription: PushSubscription | None = None
    devices: list[PushDevice] = field(default_factory=list)

    @property
    def reachable(self) -> bool:
        return self.subscription is not None or bool(self.devices)


@dataclass(frozen=True)
class Outcome:
    sent: bool  # a browser or a phone took it
    failed: bool  # nothing took it, and a retry might work


@dataclass
class Batch:
    outcomes: list[Outcome] = field(default_factory=list)
    gone_subscriptions: set[uuid.UUID] = field(default_factory=set)
    gone_devices: set[uuid.UUID] = field(default_factory=set)
    tickets: list[tuple[str, uuid.UUID]] = field(default_factory=list)

    @property
    def gone(self) -> int:
        return len(self.gone_subscriptions) + len(self.gone_devices)

    @property
    def sent(self) -> int:
        return sum(o.sent for o in self.outcomes)


async def devices_by_user(
    db: AsyncSession, user_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, list[PushDevice]]:
    ids = list(set(user_ids))
    found: dict[uuid.UUID, list[PushDevice]] = defaultdict(list)
    if not ids:
        return found
    for device in await db.scalars(select(PushDevice).where(PushDevice.user_id.in_(ids))):
        found[device.user_id].append(device)
    return found


async def recipient(db: AsyncSession, user_id: uuid.UUID) -> Recipient:
    """One member with everything they can be reached on."""
    prefs = await db.scalar(select(Profile.notification_preferences).where(Profile.id == user_id))
    subscription = await db.scalar(
        select(PushSubscription).where(PushSubscription.user_id == user_id)
    )
    devices = (await devices_by_user(db, [user_id])).get(user_id, [])
    return Recipient(user_id, push.discreet(prefs), subscription, list(devices))


async def send(items: Sequence[tuple[Recipient, dict[str, Any]]]) -> Batch:
    """One outcome per item, in order. A failure on one channel never stops
    the others, or anyone else's."""
    slots = asyncio.Semaphore(WEB_AT_ONCE)

    async def web(r: Recipient, message: dict[str, Any]) -> push.PushResult | None:
        if r.subscription is None:
            return None
        async with slots:
            try:
                return await push.send(r.subscription, message, discreet=r.discreet)
            except Exception:
                logger.exception("A web push failed")
                return push.PushResult(0, sent=False, gone=False)

    phones = [
        (i, device, expo_push.payload(device.token, message, discreet=r.discreet))
        for i, (r, message) in enumerate(items)
        for device in r.devices
    ]

    async def expo() -> list[expo_push.Ticket]:
        try:
            return await expo_push.send([p for _, _, p in phones])
        except Exception:
            logger.exception("Phone pushes failed")
            return [expo_push.Ticket(sent=False, error="exception")] * len(phones)

    web_results, tickets = await asyncio.gather(
        asyncio.gather(*(web(r, m) for r, m in items)), expo()
    )

    batch = Batch()
    sent = [False] * len(items)
    retry = [False] * len(items)
    for i, ((r, _), result) in enumerate(zip(items, web_results, strict=True)):
        if result is None:
            continue
        if result.sent:
            sent[i] = True
        elif result.gone and r.subscription is not None:
            batch.gone_subscriptions.add(r.subscription.id)
        else:
            retry[i] = True
    for (i, device, _), ticket in zip(phones, tickets, strict=True):
        if ticket.sent:
            sent[i] = True
            if ticket.id:
                batch.tickets.append((ticket.id, device.id))
        elif ticket.gone:
            batch.gone_devices.add(device.id)
        else:
            retry[i] = True
    batch.outcomes = [Outcome(sent=s, failed=not s and f) for s, f in zip(sent, retry, strict=True)]
    return batch


async def record(db: AsyncSession, batch: Batch) -> None:
    if batch.gone_subscriptions:
        await db.execute(
            delete(PushSubscription).where(PushSubscription.id.in_(batch.gone_subscriptions))
        )
    if batch.gone_devices:
        await db.execute(delete(PushDevice).where(PushDevice.id.in_(batch.gone_devices)))
    tickets = [(t, d) for t, d in batch.tickets if d not in batch.gone_devices]
    if tickets:
        await db.execute(
            insert(PushTicket)
            .values([{"id": t, "device_id": d} for t, d in tickets])
            .on_conflict_do_nothing(index_elements=["id"])
        )


@dataclass(frozen=True)
class ReceiptRun:
    checked: int
    gone: int


async def check_receipts(db: AsyncSession, now: datetime) -> ReceiptRun:
    """Reads the receipts of tickets old enough to have one, removes phones
    Google or Apple say are gone, and forgets tickets once read or a day old.
    Commits: no transaction stays open while Expo answers."""
    rows = await db.execute(
        select(PushTicket.id, PushTicket.device_id).where(
            PushTicket.created_at <= now - RECEIPT_AFTER
        )
    )
    tickets = {row.id: row.device_id for row in rows}
    await db.commit()

    found = await expo_push.receipts(list(tickets)) if tickets else {}
    gone = {
        tickets[i]
        for i, receipt in found.items()
        if i in tickets and expo_push.receipt_gone(receipt)
    }
    errors = [
        (r.get("details") or {}).get("error") or "error"
        for r in found.values()
        if r.get("status") == "error" and not expo_push.receipt_gone(r)
    ]
    if errors:
        # Kinds only: credentials or payload problems show up here.
        logger.warning("Push receipts with errors: %s", sorted(set(errors)))
    if gone:
        await db.execute(delete(PushDevice).where(PushDevice.id.in_(gone)))
    read = [i for i in found if i in tickets]
    if read:
        await db.execute(delete(PushTicket).where(PushTicket.id.in_(read)))
    await db.execute(delete(PushTicket).where(PushTicket.created_at < now - KEEP_TICKETS))
    await db.commit()
    return ReceiptRun(checked=len(read), gone=len(gone))

"""/push: the signed-in user's own web push subscription (MIGRATION_PLAN.md §8)
and their phones' push tokens (MOBILE_PLAN.md §6 B1).

Replaces the get-vapid-key and send-push-notification Edge Functions. The old
send function took any `user_id` from the body without checking the caller;
here a user can only subscribe, unsubscribe and test themselves. Sending to
others happens only in scheduled jobs and admin routes.
"""

import asyncio

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import delete, func
from sqlalchemy.dialects.postgresql import insert

from app.api.deps import CurrentUser, DbSession
from app.core.config import settings
from app.models.notifications import PushDevice, PushSubscription
from app.schemas.push import DeviceIn, PushSent, SubscriptionIn, TestPush, VapidKey
from app.services import delivery, push

router = APIRouter(prefix="/push", tags=["push"])

_sleep = asyncio.sleep  # tests replace it


def _require_configured() -> None:
    if not push.configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Notifications aren't set up on this server.",
        )


@router.get("/vapid-key", response_model=VapidKey)
async def vapid_key() -> VapidKey:
    """Public: the key a browser needs to subscribe."""
    _require_configured()
    return VapidKey(vapidPublicKey=settings.vapid_public_key)


@router.post("/subscriptions", status_code=status.HTTP_204_NO_CONTENT)
async def subscribe(body: SubscriptionIn, current_user: CurrentUser, db: DbSession) -> None:
    """Saves this browser's subscription; one per user, as before, so a
    newer browser replaces the older one."""
    values = {"endpoint": body.endpoint, "p256dh": body.keys.p256dh, "auth": body.keys.auth}
    # One statement, so two subscribes at once can't collide on user_id.
    await db.execute(
        insert(PushSubscription)
        .values(user_id=current_user.id, **values)
        .on_conflict_do_update(
            index_elements=[PushSubscription.user_id],
            set_={**values, "updated_at": func.now()},
        )
    )
    await db.commit()


@router.delete("/subscriptions", status_code=status.HTTP_204_NO_CONTENT)
async def unsubscribe(current_user: CurrentUser, db: DbSession) -> None:
    await db.execute(delete(PushSubscription).where(PushSubscription.user_id == current_user.id))
    await db.commit()


@router.post("/devices", status_code=status.HTTP_204_NO_CONTENT)
async def register_device(body: DeviceIn, current_user: CurrentUser, db: DbSession) -> None:
    """Saves this phone's token, or refreshes it; the app calls this on every
    start. A token another account registered moves to this one: it's the
    same phone, signed in as someone else now."""
    values = {"user_id": current_user.id, "platform": body.platform, "last_seen_at": func.now()}
    await db.execute(
        insert(PushDevice)
        .values(token=body.token, **values)
        .on_conflict_do_update(index_elements=[PushDevice.token], set_=values)
    )
    await db.commit()


@router.delete("/devices/{token}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_device(token: str, current_user: CurrentUser, db: DbSession) -> None:
    """Signing out on a phone stops its pushes. Someone else's token is left
    alone, and an unknown one is no error."""
    await db.execute(
        delete(PushDevice).where(PushDevice.token == token, PushDevice.user_id == current_user.id)
    )
    await db.commit()


@router.post("/test", response_model=PushSent)
async def test_push(body: TestPush, current_user: CurrentUser, db: DbSession) -> PushSent:
    """A test notification to the user's own browser and phones, now or in 30 s."""
    _require_configured()
    if body.delay_seconds:
        # Signing in read the user through this session. End that transaction
        # so no connection is held while waiting; the user stays loaded
        # (expire_on_commit=False) and the next query opens a new one.
        await db.commit()
        await _sleep(body.delay_seconds)
    recipient = await delivery.recipient(db, current_user.id)
    if not recipient.reachable:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Turn on notifications first.")

    text = (
        f"This was sent {body.delay_seconds} s after you asked, so background delivery works."
        if body.delay_seconds
        else "Notifications are working. Check-in reminders and coach messages will show here."
    )
    message = push.notification("🎉 Test notification", text, "/settings", {"type": "test"})
    # Nothing is held open while the push services answer.
    await db.commit()
    batch = await delivery.send([(recipient, message)])
    await delivery.record(db, batch)
    await db.commit()
    outcome = batch.outcomes[0]
    if not outcome.sent and not outcome.failed:
        raise HTTPException(
            status.HTTP_410_GONE,
            "This device's subscription has expired. Turn notifications on again.",
        )
    if not outcome.sent:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY, "The push service didn't accept the notification."
        )
    return PushSent(success=True, message="Notification sent")

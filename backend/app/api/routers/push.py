"""/push: the signed-in user's own web push subscription (MIGRATION_PLAN.md §8).

Replaces the get-vapid-key and send-push-notification Edge Functions. The old
send function took any `user_id` from the body without checking the caller;
here a user can only subscribe, unsubscribe and test themselves. Sending to
others happens only in scheduled jobs and admin routes.
"""

import asyncio

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert

from app.api.deps import CurrentUser, DbSession
from app.core.config import settings
from app.models.notifications import PushSubscription
from app.models.profile import Profile
from app.schemas.push import PushSent, SubscriptionIn, TestPush, VapidKey
from app.services import push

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


@router.post("/test", response_model=PushSent)
async def test_push(body: TestPush, current_user: CurrentUser, db: DbSession) -> PushSent:
    """A test notification to the user's own device, now or in 30 s."""
    _require_configured()
    if body.delay_seconds:
        # Signing in read the user through this session. End that transaction
        # so no connection is held while waiting; the user stays loaded
        # (expire_on_commit=False) and the next query opens a new one.
        await db.commit()
        await _sleep(body.delay_seconds)
    subscription = await db.scalar(
        select(PushSubscription).where(PushSubscription.user_id == current_user.id)
    )
    if subscription is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Turn on notifications first.")

    text = (
        f"This was sent {body.delay_seconds} s after you asked, so background delivery works."
        if body.delay_seconds
        else "Notifications are working. Check-in reminders and coach messages will show here."
    )
    message = push.notification("🎉 Test notification", text, "/settings", {"type": "test"})
    prefs = await db.scalar(
        select(Profile.notification_preferences).where(Profile.id == current_user.id)
    )
    result = await push.deliver(db, subscription, message, discreet=push.discreet(prefs))
    await db.commit()
    if result.gone:
        raise HTTPException(
            status.HTTP_410_GONE,
            "This device's subscription has expired. Turn notifications on again.",
        )
    if not result.sent:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY, "The push service didn't accept the notification."
        )
    return PushSent(success=True, message="Notification sent")

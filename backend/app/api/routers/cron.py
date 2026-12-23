"""/cron: scheduled jobs, called by cron-job.org (MIGRATION_PLAN.md §8).

Every route needs `Authorization: Bearer <CRON_SECRET>`. Schedules (UTC):

| Route | Schedule |
|---|---|
| `POST /cron/notifications` | `*/15 * * * *` |
| `POST /cron/proactive-check` | `0 */4 * * *` |
| `POST /cron/cleanup` | `30 3 * * *` |
"""

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete

from app.api.deps import DbSession, require_cron
from app.models.notifications import Notification, NotificationDelivery
from app.models.profile import OnlineMember
from app.models.users import EmailToken
from app.schemas.cron import CleanupRun, NotificationRun, ProactiveRun
from app.services import delivery, login_throttle, push, scheduled_notifications, token_cleanup
from app.services.ai import scheduled_check

router = APIRouter(prefix="/cron", tags=["cron"], dependencies=[Depends(require_cron)])

# Delivery rows only stop repeats within a day or a week; the old
# cleanup_old_notification_deliveries() kept 30 days, and so does this.
KEEP_DELIVERIES = timedelta(days=30)
# The bell shows the newest 20; two months is plenty to scroll back through.
KEEP_NOTIFICATIONS = timedelta(days=60)
# Presence rows count for minutes; a day without a heartbeat is long gone.
KEEP_ONLINE = timedelta(days=1)


def _now() -> datetime:  # tests replace it
    return datetime.now(UTC)


@router.post("/notifications", response_model=NotificationRun)
async def notifications(db: DbSession, dry_run: bool = False) -> NotificationRun:
    """Daily reminders, weekly reports and milestone alerts due in the last
    30 minutes. `dry_run` only counts what is due."""
    if not push.configured():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Notifications aren't set up on this server."
        )
    report = await scheduled_notifications.run(db, _now(), dry_run=dry_run)
    return NotificationRun(
        due=report.due,
        sent=report.sent,
        in_app=report.in_app,
        already_sent=report.already_sent,
        gone=report.gone,
        failed=report.failed,
        dry_run=dry_run,
    )


@router.post("/proactive-check", response_model=ProactiveRun)
async def proactive_check(db: DbSession, dry_run: bool = False) -> ProactiveRun:
    """The coach's check-in for users with push on who seem to be having a
    hard time. `dry_run` only counts who would get one; no model is called."""
    if not push.configured():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Notifications aren't set up on this server."
        )
    report = await scheduled_check.run(db, _now(), dry_run=dry_run)
    return ProactiveRun(
        checked=report.checked,
        needed=report.needed,
        created=report.created,
        without_model=report.without_model,
        sent=report.sent,
        gone=report.gone,
        failed=report.failed,
        dry_run=dry_run,
    )


@router.post("/cleanup", response_model=CleanupRun)
async def cleanup(db: DbSession) -> CleanupRun:
    """Deletes rows nothing reads any more, and phones whose push receipts
    say they're gone."""
    now = _now()
    # First, and committed on its own: no transaction is open while Expo answers.
    receipts = await delivery.check_receipts(db, now)
    deliveries = await db.execute(
        delete(NotificationDelivery).where(NotificationDelivery.created_at < now - KEEP_DELIVERIES)
    )
    bell = await db.execute(
        delete(Notification).where(Notification.created_at < now - KEEP_NOTIFICATIONS)
    )
    online = await db.execute(
        delete(OnlineMember).where(OnlineMember.last_seen < now - KEEP_ONLINE)
    )
    attempts = await login_throttle.cleanup(db, now)
    # Whole token chains only, 30 days after their newest token expired, so
    # a stolen token coming back is still caught (token_cleanup, #73).
    tokens = await token_cleanup.cleanup(db, now)
    # Email links (#145) a day after they expired.
    links = await db.execute(delete(EmailToken).where(EmailToken.expires_at < now - KEEP_ONLINE))
    await db.commit()
    return CleanupRun(
        notification_deliveries=deliveries.rowcount,
        notifications=bell.rowcount,
        online_members=online.rowcount,
        login_attempts=attempts,
        refresh_tokens=tokens,
        email_tokens=links.rowcount,
        push_receipts=receipts.checked,
        push_devices_gone=receipts.gone,
    )

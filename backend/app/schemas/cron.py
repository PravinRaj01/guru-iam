"""What the /cron routes answer. Counts only: cron-job.org keeps response
bodies in its job history, so nothing here names a user."""

from pydantic import BaseModel


class NotificationRun(BaseModel):
    due: dict[str, int]  # by type: daily_reminder, weekly_report, milestone_alert
    sent: int
    in_app: int  # new rows in the in-app list (#143), with or without push
    already_sent: int
    gone: int  # subscriptions the push service said no longer exist (deleted)
    failed: int  # given back for the next run to try again
    dry_run: bool


class ProactiveRun(BaseModel):
    checked: int  # users with push on, proactive check-ins on, not in quiet hours
    needed: int  # enough risk and past the cooldown
    created: int  # check-ins saved (fewer when the dashboard made one meanwhile)
    without_model: int  # got the fixed message
    sent: int
    gone: int  # subscriptions the push service said no longer exist (deleted)
    failed: int  # the check-in is saved and shows on the dashboard anyway
    dry_run: bool


class CleanupRun(BaseModel):
    notification_deliveries: int
    notifications: int  # in-app list rows past KEEP_NOTIFICATIONS
    online_members: int
    login_attempts: int
    refresh_tokens: int
    email_tokens: int = 0
    push_receipts: int = 0  # Expo receipts read
    push_devices_gone: int = 0  # phones the receipts said are gone

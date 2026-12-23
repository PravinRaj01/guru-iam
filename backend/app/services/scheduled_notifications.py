"""Scheduled notifications (MIGRATION_PLAN.md §8): the daily check-in
reminder, the weekly report and milestone alerts. Replaces the
send-daily-reminder, send-weekly-report and send-milestone-alert functions.

The old functions ran every minute and sent when the user's local time
equalled their chosen time. This runs every 15 minutes (cron-job.org) and
sends whatever was chosen for the last 30 minutes, so a run that fails is
made up by the next one. `notification_deliveries` (unique per user and
`dedupe_key`) stops a second send. The keys keep the old shapes; the weekly
one uses the ISO week, where the old code counted weeks from Sunday.

Each claimed item also becomes a row in `notifications` (#143), the list
behind the top-bar bell, so members with no push subscription still see
their reminders in the app. Only members with a subscription get a push.

Differences from the old functions, all deliberate:
- Only users who turned a reminder on are looked at. The old ones wrote a
  delivery row for everyone, which is how the backup came to have 6,590
  rows and no subscriptions.
- A send the push service didn't take (no answer, or any refusal but 404
  and 410) gives its delivery row back, so the next run tries once more.
- "Already checked in today" and milestone days use the user's own calendar.
  The old code compared a UTC date with a local one.
- Moods are scored whatever their case: check-ins save "Great", and the old
  weekly report looked up "great", so every week read as "balanced".
"""

import asyncio
import logging
import uuid
from collections import Counter
from dataclasses import dataclass, field
from datetime import UTC, datetime, time, timedelta, tzinfo
from statistics import mean
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.goals import UserAchievement
from app.models.journal import JournalEntry
from app.models.notifications import Notification, NotificationDelivery, PushSubscription
from app.models.profile import Profile
from app.models.recovery import CheckIn
from app.services import push, push_text
from app.services.ai.tools.data import mood_score

logger = logging.getLogger(__name__)

# Anything chosen for this long before a run is still sent by it. Runs are
# 15 minutes apart, so each time falls in two runs: one can fail.
WINDOW = timedelta(minutes=30)
MILESTONES = (1, 3, 7, 14, 21, 30, 60, 90, 100, 180, 365, 500, 730, 1000)
DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
# Pushes in flight at once; each can take up to push.TIMEOUT_SECONDS.
SEND_AT_ONCE = 10

DAILY = "daily_reminder"
WEEKLY = "weekly_report"
MILESTONE = "milestone_alert"


# --- preferences ------------------------------------------------------------


def _clock(value: Any, default: str) -> time:
    """Settings saves times as HH:MM; anything else falls back to the default."""
    for text in (value, default):
        try:
            hour, minute = str(text).split(":")[:2]
            return time(int(hour), int(minute))
        except (ValueError, TypeError):
            continue
    raise ValueError(default)


def _zone(name: Any) -> tzinfo:
    """An IANA zone name, or UTC as the old functions fell back to. A folder
    name such as "America" raises OSError, a malformed one ValueError."""
    try:
        return ZoneInfo(str(name).strip()) if name else UTC
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return UTC


def _on(prefs: dict[str, Any], switch: str, key: str, default: str) -> time | None:
    """The chosen time when the switch is on, else None. A switch that was
    never stored is on, as the column default and Settings show it (#183)."""
    return _clock(prefs.get(key), default) if prefs.get(switch, True) else None


@dataclass(frozen=True)
class Preferences:
    """`profiles.notification_preferences`, with the defaults Settings and
    the old functions used."""

    zone: tzinfo
    daily: time | None  # None: turned off
    weekly: time | None
    weekly_day: int  # 0 is Monday
    milestones: time | None
    quiet: tuple[time, time] | None

    @classmethod
    def read(cls, raw: Any) -> "Preferences":
        p = raw if isinstance(raw, dict) else {}  # JSONB: could be anything
        day = str(p.get("weekly_report_day") or "monday").lower()
        quiet = None
        if p.get("quiet_hours_enabled"):
            quiet = (
                _clock(p.get("quiet_hours_start"), "22:00"),
                _clock(p.get("quiet_hours_end"), "08:00"),
            )
        return cls(
            zone=_zone(p.get("timezone")),
            daily=_on(p, "daily_reminder", "daily_reminder_time", "09:00"),
            weekly=_on(p, "weekly_report", "weekly_report_time", "10:00"),
            weekly_day=DAYS.index(day) if day in DAYS else 0,
            # Settings has no time for these: 09:00, as before.
            milestones=_on(p, "milestone_alerts", "milestone_alert_time", "09:00"),
            quiet=quiet,
        )

    def is_quiet(self, at: time) -> bool:
        if self.quiet is None:
            return False
        start, end = self.quiet
        if start <= end:
            return start <= at < end
        return at >= start or at < end  # overnight, e.g. 22:00 to 08:00


def chosen_time_due(now: datetime, zone: tzinfo, at: time) -> datetime | None:
    """The local moment `at` that fell in the window ending `now`: today's,
    or yesterday's when the window crosses midnight."""
    today = now.astimezone(zone).date()
    for day in (today, today - timedelta(days=1)):
        when = datetime.combine(day, at, tzinfo=zone)
        if now - WINDOW < when <= now:
            return when
    return None


def days_sober_at(when: datetime, start: datetime) -> int:
    """Whole days from `start` to `when` on the user's clock, counted as the
    app's day counter counts them (date-fns `differenceInDays`)."""
    start = start.astimezone(when.tzinfo)
    days = (when.date() - start.date()).days
    if when.time() < start.time():  # the last day isn't over yet
        days -= 1
    return days


# --- messages ---------------------------------------------------------------


def _plural(count: int, word: str) -> str:
    return f"{count} {word}" if count == 1 else f"{count} {word}s"


def daily_message(streak: int, lang: str = "en") -> dict[str, Any]:
    data = {"type": DAILY, "streak": streak}
    if lang in push_text.DAILY:
        text = push_text.DAILY[lang]
        body = text["start"] if streak == 0 else text["day"].format(day=streak + 1)
        return push.notification(text["title"], body, "/check-in", data, lang=lang)
    if streak == 0:
        body = "Start your recovery journey today! A quick check-in takes just a moment."
    elif streak < 7:
        body = f"You're on day {streak + 1}! Keep building momentum with a check-in."
    elif streak < 30:
        body = f"{streak} days strong! 💪 Your daily check-in helps track your progress."
    elif streak < 90:
        body = f"Amazing! {streak} days sober. Take a moment to reflect on how far you've come."
    else:
        body = f"{streak} days! You're an inspiration. How are you feeling today?"
    return push.notification("🌅 Daily Check-in Reminder", body, "/check-in", data)


def weekly_message(
    streak: int, moods: list[str], journal_entries: int, achievements: int, lang: str = "en"
) -> dict[str, Any]:
    week = week_mood(moods)
    data = {
        "type": WEEKLY,
        "streak": streak,
        "check_ins": len(moods),
        "journal_entries": journal_entries,
        "achievements": achievements,
        "mood": week,
    }
    if lang in push_text.WEEKLY:
        text = push_text.WEEKLY[lang]
        body = text["stats"].format(check_ins=len(moods), entries=journal_entries, streak=streak)
        if week:
            body = f"{body}. {text[week]}"
        return push.notification(text["title"], body, "/progress", data, lang=lang)

    entries = "journal entry" if journal_entries == 1 else "journal entries"
    parts = [
        f"📊 Weekly Summary: {streak} day streak, {_plural(len(moods), 'check-in')}, "
        f"{journal_entries} {entries}."
    ]
    if achievements:
        parts.append(f"You earned {_plural(achievements, 'new achievement')}! 🏆")
    if week == "great":
        parts.append("Your mood was great this week! 🌟")
    elif week == "balanced":
        parts.append("You had a balanced week.")
    elif week == "hard":
        parts.append("It was a challenging week. You're still here!")
    return push.notification("📈 Your Weekly Progress Report", " ".join(parts), "/progress", data)


def week_mood(moods: list[str]) -> str | None:
    """great, balanced or hard; None with no check-ins. The bell words it."""
    if not moods:
        return None
    average = mean(mood_score(m) for m in moods)
    return "great" if average >= 4 else "balanced" if average >= 3 else "hard"


_MILESTONE_TEXT = {
    1: "You made it through your first day! Every journey starts with a single step. 💪",
    3: "Three days strong! You're building real momentum now. Keep going!",
    7: "One week sober! 🌟 This is a huge accomplishment. You're proving you can do this.",
    14: "Two weeks! Your body and mind are already thanking you. Amazing work!",
    21: "Three weeks! They say it takes 21 days to form a habit. Look at you go! 🚀",
    30: "ONE MONTH! 🏆 This is a major milestone. You should be incredibly proud.",
    60: "Two months of strength and courage. You're rewriting your story every day.",
    90: "90 days! 🎊 You've made it through the hardest part. The future is bright!",
    100: "Triple digits! 100 days of choosing yourself. Incredible! 💯",
    180: "Six months sober! Half a year of freedom. You're an inspiration! 🌈",
    365: "ONE YEAR! 🎆 365 days of strength. This is life-changing. You did it!",
    500: "500 days! You've built a new life. Keep shining! ✨",
    730: "TWO YEARS! 🏅 730 days of courage. You're living proof that recovery works.",
    1000: "1000 DAYS! 🌟 This is legendary. You're a true champion of recovery!",
}


def milestone_message(days: int, lang: str = "en") -> dict[str, Any]:
    if lang in push_text.MILESTONE:
        text = push_text.MILESTONE[lang]
        title = text["title_one"] if days == 1 else text["title"].format(days=days)
        data = {"type": MILESTONE, "days": days}
        return push.notification(title, text["body"], "/achievements", data, lang=lang)
    return push.notification(
        f"🎉 {_plural(days, 'Day')} Sober!",
        _MILESTONE_TEXT[days],
        "/achievements",
        {"type": MILESTONE, "days": days},
    )


# --- one run ----------------------------------------------------------------


@dataclass
class Due:
    user_id: uuid.UUID
    type: str
    dedupe_key: str
    message: dict[str, Any]
    subscription: PushSubscription | None  # None: in the bell only
    discreet: bool


@dataclass
class Report:
    due: dict[str, int] = field(default_factory=dict)
    sent: int = 0
    in_app: int = 0  # new rows in the bell, push or not
    already_sent: int = 0
    gone: int = 0
    failed: int = 0


async def _checked_in_since(db: AsyncSession, user_id: uuid.UUID, since: datetime) -> bool:
    found = await db.scalar(
        select(CheckIn.id).where(CheckIn.user_id == user_id, CheckIn.created_at >= since).limit(1)
    )
    return found is not None


async def _weekly(db: AsyncSession, profile: Profile, now: datetime) -> dict[str, Any]:
    week_ago = now - timedelta(days=7)
    moods = await db.scalars(
        select(CheckIn.mood).where(CheckIn.user_id == profile.id, CheckIn.created_at >= week_ago)
    )
    journal_entries = await db.scalar(
        select(func.count())
        .select_from(JournalEntry)
        .where(JournalEntry.user_id == profile.id, JournalEntry.created_at >= week_ago)
    )
    achievements = await db.scalar(
        select(func.count())
        .select_from(UserAchievement)
        .where(UserAchievement.user_id == profile.id, UserAchievement.earned_at >= week_ago)
    )
    return weekly_message(
        profile.current_streak or 0,
        list(moods),
        journal_entries or 0,
        achievements or 0,
        push_text.language(profile.preferred_language),
    )


async def due(db: AsyncSession, now: datetime) -> list[Due]:
    """What should go out in the window ending `now`: to everyone with a
    reminder on, with their subscription when they have one."""
    rows = await db.execute(
        select(Profile, PushSubscription).outerjoin(
            PushSubscription, PushSubscription.user_id == Profile.id
        )
    )
    found: list[Due] = []
    for profile, subscription in rows.all():
        for kind, key, message in await _due_for(db, profile, now):
            found.append(
                Due(
                    profile.id,
                    kind,
                    key,
                    message,
                    subscription,
                    push.discreet(profile.notification_preferences),
                )
            )
    return found


def _when(prefs: Preferences, at: time | None, now: datetime) -> datetime | None:
    """The chosen local moment, if it's on, not in quiet hours and due now."""
    if at is None or prefs.is_quiet(at):
        return None
    return chosen_time_due(now, prefs.zone, at)


async def _due_for(
    db: AsyncSession, profile: Profile, now: datetime
) -> list[tuple[str, str, dict[str, Any]]]:
    prefs = Preferences.read(profile.notification_preferences)
    streak = profile.current_streak or 0
    lang = push_text.language(profile.preferred_language)
    found = []

    when = _when(prefs, prefs.daily, now)
    if when is not None:
        midnight = datetime.combine(when.date(), time(0), tzinfo=prefs.zone)
        if not await _checked_in_since(db, profile.id, midnight):
            key = f"{DAILY}:{when.date().isoformat()}:{when:%H:%M}"
            found.append((DAILY, key, daily_message(streak, lang)))

    when = _when(prefs, prefs.weekly, now)
    if when is not None and when.weekday() == prefs.weekly_day:
        year, week, _ = when.isocalendar()
        key = f"{WEEKLY}:{year}-W{week:02d}:{DAYS[prefs.weekly_day]}:{when:%H:%M}"
        found.append((WEEKLY, key, await _weekly(db, profile, now)))

    when = _when(prefs, prefs.milestones, now)
    if when is not None:
        days = days_sober_at(when, profile.sobriety_start_date)
        if days in MILESTONES:
            key = f"{MILESTONE}:{when.date().isoformat()}:{days}:{when:%H:%M}"
            found.append((MILESTONE, key, milestone_message(days, lang)))
    return found


async def _claim(db: AsyncSession, items: list[Due], now: datetime) -> list[Due]:
    """Writes a delivery row for each; returns those no earlier run had sent."""
    if not items:
        return []
    claimed = await db.execute(
        insert(NotificationDelivery)
        .values(
            [
                {
                    "user_id": d.user_id,
                    "type": d.type,
                    "scheduled_for": now,
                    "dedupe_key": d.dedupe_key,
                }
                for d in items
            ]
        )
        .on_conflict_do_nothing(index_elements=["user_id", "dedupe_key"])
        .returning(NotificationDelivery.user_id, NotificationDelivery.dedupe_key)
    )
    new = {(row.user_id, row.dedupe_key) for row in claimed}
    return [d for d in items if (d.user_id, d.dedupe_key) in new]


def bell_row(user_id: uuid.UUID, kind: str, dedupe_key: str, message: dict[str, Any]) -> dict:
    """A `notifications` row from a push message: the numbers the app words
    in the member's language, and the page a tap opens."""
    data = {k: v for k, v in message.get("data", {}).items() if k != "type"}
    return {
        "user_id": user_id,
        "type": kind,
        "data": data,
        "url": message["url"],
        "dedupe_key": dedupe_key,
    }


async def _add_to_bell(db: AsyncSession, items: list[Due]) -> int:
    """One bell row per item. A push given back and claimed again by the next
    run finds its row already there."""
    if not items:
        return 0
    added = await db.execute(
        insert(Notification)
        .values([bell_row(d.user_id, d.type, d.dedupe_key, d.message) for d in items])
        .on_conflict_do_nothing(index_elements=["user_id", "dedupe_key"])
        .returning(Notification.id)
    )
    return len(added.all())


async def run(db: AsyncSession, now: datetime, *, dry_run: bool = False) -> Report:
    items = await due(db, now)
    report = Report(due=dict(Counter(d.type for d in items)))
    if dry_run:
        return report

    # Claimed and committed before sending, so an overlapping run can't send
    # the same thing, and no transaction stays open while pushes are out.
    claimed = await _claim(db, items, now)
    report.in_app = await _add_to_bell(db, claimed)
    await db.commit()
    report.already_sent = len(items) - len(claimed)
    to_push = [d for d in claimed if d.subscription is not None]

    slots = asyncio.Semaphore(SEND_AT_ONCE)

    async def send(item: Due) -> push.PushResult:
        async with slots:
            try:
                return await push.send(item.subscription, item.message, discreet=item.discreet)
            except Exception:
                # One bad subscription (say, keys a push service would never
                # accept) mustn't stop everyone else's.
                logger.exception("Scheduled push to a subscription failed")
                return push.PushResult(0, sent=False, gone=False)

    results = await asyncio.gather(*(send(d) for d in to_push))

    gone: set[uuid.UUID] = set()
    for item, result in zip(to_push, results, strict=True):
        if result.sent:
            report.sent += 1
        elif result.gone:
            report.gone += 1
            gone.add(item.subscription.id)
        else:
            # Give the row back: the next run, still inside the window, tries
            # once more. After that the window has passed, so a push service
            # that keeps refusing gets at most two tries.
            report.failed += 1
            await db.execute(
                delete(NotificationDelivery).where(
                    NotificationDelivery.user_id == item.user_id,
                    NotificationDelivery.dedupe_key == item.dedupe_key,
                )
            )
    if gone:
        await db.execute(delete(PushSubscription).where(PushSubscription.id.in_(gone)))
    await db.commit()
    logger.info("Scheduled notifications: %s", report)
    return report

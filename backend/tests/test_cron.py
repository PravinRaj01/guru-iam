"""/cron: the scheduled notifications and the daily cleanup.

Each test picks the time the run thinks it is (`cron_routes._now`). Times
are in Kuala Lumpur (UTC+8, no daylight saving) unless a test says otherwise;
2026-12-18 is a Friday in ISO week 51."""

import json
from collections.abc import Iterator
from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.api.routers import cron as cron_routes
from app.core.config import settings
from app.services import scheduled_notifications as sn
from tests.conftest import bearer, signup
from tests.expo_fakes import FakeExpo, token
from tests.push_fakes import API, Browser, FakePushService, subscribe

KL = "Asia/Kuala_Lumpur"
SECRET = "test-cron-secret-0123456789abcdef"
ALL_OFF = {
    "daily_reminder": False,
    "weekly_report": False,
    "milestone_alerts": False,
    "discreet_notifications": False,  # these tests read what each message says
}


@pytest.fixture
def cron(monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    monkeypatch.setattr(settings, "cron_secret", SECRET)
    return {"Authorization": f"Bearer {SECRET}"}


@pytest.fixture(autouse=True)
async def only_this_tests_users(engine: AsyncEngine) -> None:
    """A run looks at everyone with a reminder on: start each test with none."""
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM push_subscriptions"))
        await conn.execute(text("DELETE FROM push_devices"))
        await conn.execute(text("DELETE FROM notification_deliveries"))
        await conn.execute(text("DELETE FROM notifications"))
        await conn.execute(text("UPDATE profiles SET notification_preferences = NULL"))


async def member(
    client: httpx.AsyncClient,
    engine: AsyncEngine,
    prefs: dict | None,
    *,
    start: str | None = None,
    streak: int = 0,
    subscribed: bool = True,
) -> tuple[dict, Browser]:
    me = await signup(client)
    browser = Browser.unique()
    if subscribed:
        await subscribe(client, me, browser)
    values = {
        "u": me["user"]["id"],
        "p": None if prefs is None else json.dumps({**ALL_OFF, "timezone": KL, **prefs}),
        "s": streak,
        "start": datetime.fromisoformat(start) if start else datetime.now(UTC),
    }
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "UPDATE profiles SET notification_preferences = CAST(:p AS jsonb),"
                " current_streak = :s, sobriety_start_date = :start WHERE id = :u"
            ),
            values,
        )
    return me, browser


async def add_row(engine: AsyncEngine, sql: str, **values) -> None:
    async with engine.begin() as conn:
        await conn.execute(text(sql), values)


async def bell(engine: AsyncEngine, me: dict) -> list[dict]:
    """The member's in-app notifications (#143), oldest first."""
    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT type, data, url, dedupe_key, read_at FROM notifications"
                " WHERE user_id = :u ORDER BY created_at"
            ),
            {"u": me["user"]["id"]},
        )
        return [dict(row._mapping) for row in rows]


async def deliveries(engine: AsyncEngine, me: dict) -> list[str]:
    async with engine.connect() as conn:
        rows = await conn.scalars(
            text("SELECT dedupe_key FROM notification_deliveries WHERE user_id = :u"),
            {"u": me["user"]["id"]},
        )
        return list(rows)


@pytest.fixture
def run_at(client: httpx.AsyncClient, cron: dict, monkeypatch: pytest.MonkeyPatch):
    async def run(when: str, **params) -> dict:
        monkeypatch.setattr(cron_routes, "_now", lambda: datetime.fromisoformat(when))
        response = await client.post(f"{API}/cron/notifications", headers=cron, params=params)
        assert response.status_code == 200, response.text
        return response.json()

    return run


@pytest.fixture
def push_ready(vapid, service: FakePushService) -> Iterator[FakePushService]:
    yield service


# --- access ----------------------------------------------------------------------


async def test_cron_routes_need_the_secret(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch, vapid
) -> None:
    for route in ("notifications", "proactive-check", "cleanup"):
        # No secret set: the jobs are off, whatever is sent.
        response = await client.post(f"{API}/cron/{route}", headers={"Authorization": "Bearer x"})
        assert response.status_code == 503

    monkeypatch.setattr(settings, "cron_secret", SECRET)
    for route in ("notifications", "proactive-check", "cleanup"):
        assert (await client.post(f"{API}/cron/{route}")).status_code == 401
        wrong = {"Authorization": f"Bearer {SECRET[:-1]}x"}
        assert (await client.post(f"{API}/cron/{route}", headers=wrong)).status_code == 401
        # A user's own token isn't the secret either.
        me = await signup(client)
        mine = {"Authorization": f"Bearer {me['access_token']}"}
        assert (await client.post(f"{API}/cron/{route}", headers=mine)).status_code == 401


async def test_without_push_keys_notifications_are_off(
    client: httpx.AsyncClient, cron: dict
) -> None:
    response = await client.post(f"{API}/cron/notifications", headers=cron)
    assert response.status_code == 503


# --- daily reminder --------------------------------------------------------------


async def test_a_daily_reminder_goes_out_once_at_the_chosen_local_time(
    client, engine, push_ready: FakePushService, run_at
) -> None:
    me, browser = await member(
        client, engine, {"daily_reminder": True, "daily_reminder_time": "11:00"}, streak=3
    )

    assert (await run_at("2026-12-18T02:55:00+00:00"))["due"] == {}  # 10:55 there
    first = await run_at("2026-12-18T03:10:00+00:00")  # 11:10
    again = await run_at("2026-12-18T03:25:00+00:00")  # 11:25: still in the window
    late = await run_at("2026-12-18T03:45:00+00:00")  # 11:45: past it

    assert first["sent"] == 1
    assert (again["sent"], again["already_sent"]) == (0, 1)
    assert late["due"] == {}
    [message] = push_ready.received(browser)
    assert message["title"] == "🌅 Daily Check-in Reminder"
    assert message["body"] == "You're on day 4! Keep building momentum with a check-in."
    assert message["url"] == "/check-in"
    assert message["data"] == {"type": "daily_reminder", "streak": 3}
    assert await deliveries(engine, me) == ["daily_reminder:2026-12-18:11:00"]
    # One bell row too, with the numbers the app words in the member's language.
    assert (first["in_app"], again["in_app"]) == (1, 0)
    assert await bell(engine, me) == [
        {
            "type": "daily_reminder",
            "data": {"streak": 3},
            "url": "/check-in",
            "dedupe_key": "daily_reminder:2026-12-18:11:00",
            "read_at": None,
        }
    ]


async def test_a_check_in_that_local_day_skips_the_reminder(
    client, engine, push_ready: FakePushService, run_at
) -> None:
    prefs = {"daily_reminder": True, "daily_reminder_time": "11:00"}
    today, today_browser = await member(client, engine, prefs)
    yesterday, yesterday_browser = await member(client, engine, prefs)
    insert = "INSERT INTO check_ins (user_id, mood, created_at) VALUES (:u, 'Good', :at)"
    # 00:30 on the 18th there is still the 17th in UTC: the old code missed it.
    await add_row(
        engine, insert, u=today["user"]["id"], at=datetime.fromisoformat("2026-12-17T16:30Z")
    )
    await add_row(
        engine, insert, u=yesterday["user"]["id"], at=datetime.fromisoformat("2026-12-17T15:30Z")
    )

    report = await run_at("2026-12-18T03:10:00+00:00")

    assert report["sent"] == 1
    assert push_ready.received(today_browser) == []
    assert len(push_ready.received(yesterday_browser)) == 1


async def test_quiet_hours_hold_back_a_reminder_inside_them(
    client, engine, push_ready: FakePushService, run_at
) -> None:
    quiet = {"quiet_hours_enabled": True, "quiet_hours_start": "22:00", "quiet_hours_end": "08:00"}
    _, inside = await member(
        client, engine, {**quiet, "daily_reminder": True, "daily_reminder_time": "07:00"}
    )
    _, after = await member(
        client, engine, {**quiet, "daily_reminder": True, "daily_reminder_time": "08:00"}
    )

    await run_at("2026-12-17T23:05:00+00:00")  # 07:05 there
    await run_at("2026-12-18T00:05:00+00:00")  # 08:05

    assert push_ready.received(inside) == []
    assert len(push_ready.received(after)) == 1


async def test_a_reminder_just_before_midnight_is_sent_after_it(
    client, engine, push_ready: FakePushService, run_at
) -> None:
    me, browser = await member(
        client, engine, {"daily_reminder": True, "daily_reminder_time": "23:55"}
    )

    await run_at("2026-12-18T16:05:00+00:00")  # 00:05 on the 19th there

    assert len(push_ready.received(browser)) == 1
    assert await deliveries(engine, me) == ["daily_reminder:2026-12-18:23:55"]


async def test_daylight_saving_time_is_followed(
    client, engine, push_ready: FakePushService, run_at
) -> None:
    # London moves to BST at 01:00 UTC on 2026-03-29: 09:00 there is 08:00 UTC.
    _, browser = await member(
        client,
        engine,
        {"timezone": "Europe/London", "daily_reminder": True, "daily_reminder_time": "09:00"},
    )

    await run_at("2026-03-29T07:05:00+00:00")
    assert push_ready.received(browser) == []
    await run_at("2026-03-29T08:05:00+00:00")
    assert len(push_ready.received(browser)) == 1


# --- weekly report ---------------------------------------------------------------


async def test_the_weekly_report_sums_up_the_last_seven_days(
    client, engine, push_ready: FakePushService, run_at
) -> None:
    prefs = {"weekly_report": True, "weekly_report_day": "friday", "weekly_report_time": "10:00"}
    me, browser = await member(client, engine, prefs, streak=12)
    other_day, other_browser = await member(
        client, engine, {**prefs, "weekly_report_day": "monday"}
    )
    uid = me["user"]["id"]
    insert = "INSERT INTO check_ins (user_id, mood, created_at) VALUES (:u, :m, :at)"
    for mood, days_ago in (("Great", 1), ("Good", 3), ("Difficult", 10)):
        at = datetime.fromisoformat("2026-12-18T02:00Z") - timedelta(days=days_ago)
        await add_row(engine, insert, u=uid, m=mood, at=at)
    await add_row(
        engine,
        "INSERT INTO journal_entries (user_id, content, created_at) VALUES (:u, 'x', :at)",
        u=uid,
        at=datetime.fromisoformat("2026-12-16T02:00Z"),
    )

    report = await run_at("2026-12-18T02:05:00+00:00")  # Friday 10:05 there

    assert report["due"] == {"weekly_report": 1}
    [message] = push_ready.received(browser)
    assert message["title"] == "📈 Your Weekly Progress Report"
    # The two check-ins this week are Great and Good: the old function scored
    # every capitalised mood as 3 ("balanced").
    assert message["body"] == (
        "📊 Weekly Summary: 12 day streak, 2 check-ins, 1 journal entry. "
        "Your mood was great this week! 🌟"
    )
    assert message["url"] == "/progress"
    assert await deliveries(engine, me) == ["weekly_report:2026-W51:friday:10:00"]
    [row] = await bell(engine, me)
    assert row["data"] == {
        "streak": 12,
        "check_ins": 2,
        "journal_entries": 1,
        "achievements": 0,
        "mood": "great",
    }
    assert push_ready.received(other_browser) == []
    assert await deliveries(engine, other_day) == []


def test_weekly_message_wording() -> None:
    body = sn.weekly_message(1, ["Struggling", "Difficult"], 0, 2)["body"]
    assert body == (
        "📊 Weekly Summary: 1 day streak, 2 check-ins, 0 journal entries. "
        "You earned 2 new achievements! 🏆 It was a challenging week. You're still here!"
    )
    body = sn.weekly_message(0, ["okay"], 3, 1)["body"]
    assert "1 check-in, 3 journal entries" in body
    assert "You earned 1 new achievement!" in body
    assert body.endswith("You had a balanced week.")
    # No check-ins: nothing to say about mood.
    assert sn.weekly_message(0, [], 0, 0)["body"].endswith("0 journal entries.")


# --- milestones ------------------------------------------------------------------


async def test_a_milestone_alert_matches_the_apps_day_counter(
    client, engine, push_ready: FakePushService, run_at
) -> None:
    prefs = {"milestone_alerts": True}
    # Started at midnight there 7 days ago: 7 full days by 09:00.
    week, week_browser = await member(client, engine, prefs, start="2026-12-11T00:00:00+08:00")
    # Started at 15:00: the dashboard still says 6 days at 09:00.
    almost, almost_browser = await member(client, engine, prefs, start="2026-12-11T15:00:00+08:00")
    _, off_browser = await member(
        client, engine, {"milestone_alerts": False}, start="2026-12-11T00:00:00+08:00"
    )

    await run_at("2026-12-18T01:05:00+00:00")  # 09:05 there

    [message] = push_ready.received(week_browser)
    assert message["title"] == "🎉 7 Days Sober!"
    assert message["body"].startswith("One week sober!")
    assert message["url"] == "/achievements"
    assert message["data"] == {"type": "milestone_alert", "days": 7}
    assert await deliveries(engine, week) == ["milestone_alert:2026-12-18:7:09:00"]
    assert push_ready.received(almost_browser) == []
    assert await deliveries(engine, almost) == []
    assert push_ready.received(off_browser) == []


def test_days_are_counted_like_the_dashboard() -> None:
    zone = ZoneInfo(KL)
    at_nine = datetime(2026, 12, 18, 9, 0, tzinfo=zone)
    assert sn.days_sober_at(at_nine, datetime(2026, 12, 11, 0, 0, tzinfo=zone)) == 7
    assert sn.days_sober_at(at_nine, datetime(2026, 12, 11, 9, 0, tzinfo=zone)) == 7
    assert sn.days_sober_at(at_nine, datetime(2026, 12, 11, 9, 1, tzinfo=zone)) == 6
    # A start stored in UTC is read on the user's clock: 16:00 UTC is midnight there.
    assert sn.days_sober_at(at_nine, datetime(2026, 12, 10, 16, 0, tzinfo=UTC)) == 7
    assert sn.days_sober_at(at_nine, datetime(2026, 12, 18, 0, 0, tzinfo=zone)) == 0


# --- who is looked at, and what happens when a push fails ------------------------


async def test_without_push_a_reminder_still_reaches_the_bell(
    client, engine, push_ready: FakePushService, run_at
) -> None:
    prefs = {"daily_reminder": True, "daily_reminder_time": "11:00"}
    me, _ = await member(client, engine, prefs, subscribed=False)
    off, _ = await member(client, engine, {}, subscribed=False)  # nothing turned on

    report = await run_at("2026-12-18T03:10:00+00:00")

    assert report["due"] == {"daily_reminder": 1}
    assert (report["sent"], report["in_app"]) == (0, 1)
    assert push_ready.requests == []
    assert [n["type"] for n in await bell(engine, me)] == ["daily_reminder"]
    assert await bell(engine, off) == []
    assert await deliveries(engine, off) == []


async def test_a_gone_subscription_is_deleted(
    client, engine, push_ready: FakePushService, run_at
) -> None:
    me, _ = await member(client, engine, {"daily_reminder": True, "daily_reminder_time": "11:00"})
    push_ready.status = 410

    report = await run_at("2026-12-18T03:10:00+00:00")

    assert (report["sent"], report["gone"]) == (0, 1)
    async with engine.connect() as conn:
        left = await conn.scalar(
            text("SELECT count(*) FROM push_subscriptions WHERE user_id = :u"),
            {"u": me["user"]["id"]},
        )
    assert left == 0


async def test_a_reminder_reaches_a_phone_without_a_browser(
    client, engine, push_ready: FakePushService, run_at, expo: FakeExpo
) -> None:
    me, _ = await member(
        client,
        engine,
        {"daily_reminder": True, "daily_reminder_time": "11:00"},
        streak=3,
        subscribed=False,
    )
    phone = token()
    response = await client.post(
        f"{API}/push/devices", headers=bearer(me), json={"token": phone, "platform": "android"}
    )
    assert response.status_code == 204

    report = await run_at("2026-12-18T03:10:00+00:00")

    assert (report["sent"], report["failed"]) == (1, 0)
    [message] = expo.received(phone)
    assert message["title"] == "🌅 Daily Check-in Reminder"
    assert message["data"] == {"type": "daily_reminder", "streak": 3, "url": "/check-in"}
    assert message["channelId"] == "reminders"


async def test_a_gone_phone_is_dropped_by_the_run(
    client, engine, push_ready: FakePushService, run_at, expo: FakeExpo
) -> None:
    me, browser = await member(
        client, engine, {"daily_reminder": True, "daily_reminder_time": "11:00"}
    )
    phone = token()
    await client.post(
        f"{API}/push/devices", headers=bearer(me), json={"token": phone, "platform": "android"}
    )
    expo.errors[phone] = "DeviceNotRegistered"

    report = await run_at("2026-12-18T03:10:00+00:00")

    # The browser took it, so it counts as sent and isn't given back.
    assert (report["sent"], report["gone"], report["failed"]) == (1, 1, 0)
    assert len(push_ready.received(browser)) == 1
    async with engine.connect() as conn:
        left = await conn.scalar(
            text("SELECT count(*) FROM push_devices WHERE token = :t"), {"t": phone}
        )
    assert left == 0
    assert await deliveries(engine, me) == ["daily_reminder:2026-12-18:11:00"]


async def test_a_failed_push_is_tried_again_by_the_next_run(
    client, engine, push_ready: FakePushService, run_at
) -> None:
    me, browser = await member(
        client, engine, {"daily_reminder": True, "daily_reminder_time": "11:00"}
    )
    push_ready.status = 503

    first = await run_at("2026-12-18T03:05:00+00:00")
    assert (first["sent"], first["failed"]) == (0, 1)
    assert await deliveries(engine, me) == []  # given back

    push_ready.status = 201
    second = await run_at("2026-12-18T03:20:00+00:00")
    assert second["sent"] == 1
    assert len(push_ready.requests) == 2
    assert len(push_ready.received(browser)) == 2  # both attempts carried the reminder
    assert len(await bell(engine, me)) == 1  # the retry found its bell row there


async def test_one_broken_subscription_doesnt_stop_the_others(
    client, engine, push_ready: FakePushService, run_at, monkeypatch: pytest.MonkeyPatch
) -> None:
    prefs = {"daily_reminder": True, "daily_reminder_time": "11:00"}
    broken, broken_browser = await member(client, engine, prefs)
    _, fine_browser = await member(client, engine, prefs)
    real_send = sn.push.send

    async def send(subscription, message, *, discreet):
        if subscription.endpoint == broken_browser.endpoint:
            raise ValueError("keys no push service would accept")
        return await real_send(subscription, message, discreet=discreet)

    monkeypatch.setattr(sn.push, "send", send)

    report = await run_at("2026-12-18T03:10:00+00:00")

    assert (report["sent"], report["failed"]) == (1, 1)
    assert len(push_ready.received(fine_browser)) == 1
    assert await deliveries(engine, broken) == []  # given back for the next run


async def test_a_dry_run_only_counts(client, engine, push_ready: FakePushService, run_at) -> None:
    me, _ = await member(client, engine, {"daily_reminder": True, "daily_reminder_time": "11:00"})

    report = await run_at("2026-12-18T03:10:00+00:00", dry_run="true")

    assert report == {
        "due": {"daily_reminder": 1},
        "sent": 0,
        "in_app": 0,
        "already_sent": 0,
        "gone": 0,
        "failed": 0,
        "dry_run": True,
    }
    assert push_ready.requests == []
    assert await deliveries(engine, me) == []
    assert await bell(engine, me) == []


async def test_unreadable_preferences_fall_back_to_the_defaults(
    client, engine, push_ready: FakePushService, run_at
) -> None:
    _, odd = await member(
        client,
        engine,
        {"timezone": "Mars/Olympus_Mons", "daily_reminder": True, "daily_reminder_time": "25:99"},
    )
    # No preferences at all: on, as a new profile's column default and
    # Settings show it (#183).
    _, unset = await member(client, engine, None)

    await run_at("2026-12-18T09:05:00+00:00")  # 09:00 UTC, the defaults

    assert len(push_ready.received(odd)) == 1
    assert len(push_ready.received(unset)) == 1


def test_preferences_read() -> None:
    prefs = sn.Preferences.read(
        {
            "timezone": KL,
            "daily_reminder": True,
            "daily_reminder_time": "7:5",
            "weekly_report": True,
            "weekly_report_day": "Sunday",
            "milestone_alerts": False,
            "quiet_hours_enabled": True,
            "quiet_hours_start": "13:00",
            "quiet_hours_end": "14:30",
        }
    )
    assert prefs.daily == time(7, 5)
    assert prefs.weekly == time(10, 0)  # the default when unset
    assert prefs.weekly_day == 6
    assert prefs.milestones is None
    assert prefs.is_quiet(time(13, 0)) and prefs.is_quiet(time(14, 29))
    assert not prefs.is_quiet(time(14, 30)) and not prefs.is_quiet(time(12, 59))


@pytest.mark.parametrize("name", ["America", "Asia/", "../etc/passwd", "Mars/Base", "", None])
def test_an_unknown_time_zone_means_utc(name) -> None:
    assert sn.Preferences.read({"timezone": name}).zone is UTC


@pytest.mark.parametrize("raw", [None, {}, [], "on", 3])
def test_switches_that_were_never_stored_are_on(raw) -> None:
    """Settings shows a missing switch as on and a new profile stores them on;
    the scheduler agrees (#183). Anything unreadable counts as missing."""
    prefs = sn.Preferences.read(raw)
    assert (prefs.daily, prefs.weekly, prefs.milestones, prefs.zone) == (
        time(9, 0),
        time(10, 0),
        time(9, 0),
        UTC,
    )


def test_a_switch_stored_as_off_stays_off() -> None:
    prefs = sn.Preferences.read(
        {"daily_reminder": False, "weekly_report": False, "milestone_alerts": False}
    )
    assert (prefs.daily, prefs.weekly, prefs.milestones) == (None, None, None)


# --- cleanup ---------------------------------------------------------------------


async def test_cleanup_deletes_only_what_nothing_reads(
    client: httpx.AsyncClient, engine: AsyncEngine, cron: dict
) -> None:
    me = await signup(client)
    uid = me["user"]["id"]
    now = datetime.now(UTC)
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM online_members"))
        for days, key in ((31, "old"), (29, "recent")):
            await conn.execute(
                text(
                    "INSERT INTO notification_deliveries (user_id, type, scheduled_for,"
                    " dedupe_key, created_at) VALUES (:u, 'daily_reminder', :at, :k, :at)"
                ),
                {"u": uid, "at": now - timedelta(days=days), "k": key},
            )
        for days, key in ((61, "old"), (59, "recent")):
            await conn.execute(
                text(
                    "INSERT INTO notifications (user_id, type, url, dedupe_key, created_at)"
                    " VALUES (:u, 'daily_reminder', '/check-in', :k, :at)"
                ),
                {"u": uid, "at": now - timedelta(days=days), "k": key},
            )
        await conn.execute(
            text("INSERT INTO online_members (user_id, last_seen) VALUES (:u, :at)"),
            {"u": uid, "at": now - timedelta(days=2)},
        )
        for hours in (30, 1):
            await conn.execute(
                text(
                    "INSERT INTO login_attempts (email, ip, succeeded, created_at)"
                    " VALUES ('a@example.com', '1.2.3.4', false, :at)"
                ),
                {"at": now - timedelta(hours=hours)},
            )
        for hours, digest in ((30, "old"), (1, "live")):
            await conn.execute(
                text(
                    "INSERT INTO email_tokens (user_id, purpose, token_hash, email, expires_at)"
                    " VALUES (:u, 'confirm', :h, :e, :at)"
                ),
                {
                    "u": uid,
                    "h": digest,
                    "e": me["user"]["email"],
                    "at": now - timedelta(hours=hours),
                },
            )

    response = await client.post(f"{API}/cron/cleanup", headers=cron)

    assert response.status_code == 200
    assert response.json() == {
        "notification_deliveries": 1,
        "notifications": 1,
        "online_members": 1,
        "login_attempts": 1,
        "refresh_tokens": 0,  # every chain here is younger than the 30-day window
        "email_tokens": 1,  # a link a few hours past expiry stays a day
        "push_receipts": 0,
        "push_devices_gone": 0,
    }
    assert await deliveries(engine, me) == ["recent"]
    assert [n["dedupe_key"] for n in await bell(engine, me)] == ["recent"]


# --- discreet notifications (#76) --------------------------------------------------


async def test_scheduled_pushes_are_discreet_unless_turned_off(
    client, engine, push_ready: FakePushService, run_at
) -> None:
    start = "2026-12-11T00:00:00+08:00"  # 7 full days by 09:00 there
    discreet, discreet_browser = await member(
        client, engine, {"milestone_alerts": True, "discreet_notifications": True}, start=start
    )
    _, default_browser = await member(client, engine, None, start=start)
    _, detailed_browser = await member(client, engine, {"milestone_alerts": True}, start=start)

    await run_at("2026-12-18T01:05:00+00:00")  # 09:05 there

    [message] = push_ready.received(discreet_browser)
    assert (message["title"], message["body"]) == (sn.push.DISCREET_TITLE, sn.push.DISCREET_BODY)
    assert message["url"] == "/achievements"  # a tap still opens the right page
    assert await deliveries(engine, discreet) == ["milestone_alert:2026-12-18:7:09:00"]
    # No preferences saved at all: the defaults apply, discreet included.
    for received in push_ready.received(default_browser):
        assert (received["title"], received["body"]) == (
            sn.push.DISCREET_TITLE,
            sn.push.DISCREET_BODY,
        )
    [detailed] = push_ready.received(detailed_browser)
    assert detailed["title"] == "🎉 7 Days Sober!"


# --- refresh token retention (#73) ------------------------------------------------


async def _token(
    conn: AsyncConnection, user_id: str, name: str, expires: datetime, replaced_by: str | None
) -> str:
    """Inserts a refresh token row and returns its id."""
    return (
        await conn.execute(
            text(
                "INSERT INTO refresh_tokens (user_id, token_hash, expires_at, replaced_by,"
                " revoked_at) VALUES (:u, :h, :e, :r, :revoked) RETURNING id"
            ),
            {
                "u": user_id,
                "h": f"{name}-{user_id}",
                "e": expires,
                "r": replaced_by,
                "revoked": None if replaced_by is None else datetime.now(UTC),
            },
        )
    ).scalar_one()


async def _token_hashes(engine: AsyncEngine, user_id: str) -> set[str]:
    async with engine.connect() as conn:
        rows = await conn.scalars(
            text("SELECT token_hash FROM refresh_tokens WHERE user_id = :u"), {"u": user_id}
        )
        return {row.split("-")[0] for row in rows}


async def test_cleanup_deletes_whole_token_chains_past_the_window(
    client: httpx.AsyncClient, engine: AsyncEngine, cron: dict
) -> None:
    me = await signup(client)
    uid = me["user"]["id"]
    now = datetime.now(UTC)
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM refresh_tokens WHERE user_id = :u"), {"u": uid})
        # Newest token expired 31 days ago: the whole chain goes.
        c = await _token(conn, uid, "c", now - timedelta(days=31), None)
        b = await _token(conn, uid, "b", now - timedelta(days=45), c)
        await _token(conn, uid, "a", now - timedelta(days=60), b)
        # Newest expired 29 days ago: still inside the window.
        e = await _token(conn, uid, "e", now - timedelta(days=29), None)
        await _token(conn, uid, "d", now - timedelta(days=50), e)
        # Still being refreshed: its long-expired first token stays, so a
        # replay of it is still caught.
        g = await _token(conn, uid, "g", now + timedelta(days=20), None)
        await _token(conn, uid, "f", now - timedelta(days=90), g)

    response = await client.post(f"{API}/cron/cleanup", headers=cron)

    assert response.status_code == 200
    assert response.json()["refresh_tokens"] == 3
    assert await _token_hashes(engine, uid) == {"d", "e", "f", "g"}


async def test_a_replayed_old_token_is_still_caught_after_cleanup(
    client: httpx.AsyncClient, engine: AsyncEngine, cron: dict
) -> None:
    session = await signup(client)
    rotated = (
        await client.post(f"{API}/auth/refresh", json={"refresh_token": session["refresh_token"]})
    ).json()
    async with engine.begin() as conn:
        # The first token expired long ago and was rotated away outside the
        # race window; its chain is still live through the rotated token.
        await conn.execute(
            text(
                "UPDATE refresh_tokens SET expires_at = now() - interval '90 days',"
                " revoked_at = now() - interval '89 days'"
                " WHERE user_id = :u AND replaced_by IS NOT NULL"
            ),
            {"u": session["user"]["id"]},
        )

    await client.post(f"{API}/cron/cleanup", headers=cron)
    replay = await client.post(
        f"{API}/auth/refresh", json={"refresh_token": session["refresh_token"]}
    )

    assert replay.status_code == 401
    # The replay revoked the live session too.
    again = await client.post(
        f"{API}/auth/refresh", json={"refresh_token": rotated["refresh_token"]}
    )
    assert again.status_code == 401

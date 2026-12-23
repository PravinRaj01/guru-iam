"""Phones (#236, MOBILE_PLAN.md §6 B1): /push/devices, the Expo sender, the
one delivery path every push takes, and the receipt check in /cron/cleanup.
Expo is faked for every test (tests/expo_fakes.py)."""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import settings
from app.models.notifications import PushDevice, PushSubscription
from app.services import delivery, expo_push, push, push_text
from tests.conftest import bearer, signup
from tests.expo_fakes import FakeExpo, token
from tests.push_fakes import API, Browser, FakePushService, subscribe

SECRET = "test-cron-secret-0123456789abcdef"


async def register(
    client: httpx.AsyncClient, me: dict, push_token: str, platform: str = "android"
) -> httpx.Response:
    return await client.post(
        f"{API}/push/devices",
        headers=bearer(me),
        json={"token": push_token, "platform": platform},
    )


async def devices(engine: AsyncEngine, push_token: str | None = None) -> list[dict]:
    sql = "SELECT d.*, u.email FROM push_devices d JOIN users u ON u.id = d.user_id"
    async with engine.connect() as conn:
        if push_token is None:
            rows = await conn.execute(text(sql))
        else:
            rows = await conn.execute(text(f"{sql} WHERE d.token = :t"), {"t": push_token})
        return [dict(r._mapping) for r in rows]


async def detailed(client: httpx.AsyncClient, me: dict) -> None:
    """Discreet notifications off, to read what a message says."""
    response = await client.patch(
        f"{API}/profiles/me",
        headers=bearer(me),
        json={"notification_preferences": {"discreet_notifications": False}},
    )
    assert response.status_code == 200, response.text


# --- /push/devices -----------------------------------------------------------------


async def test_registering_a_phone_needs_sign_in(client: httpx.AsyncClient) -> None:
    response = await client.post(
        f"{API}/push/devices", json={"token": token(), "platform": "android"}
    )
    assert response.status_code == 401


async def test_a_phone_registers_once_and_refreshes(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await signup(client)
    phone = token()

    assert (await register(client, me, phone)).status_code == 204
    [first] = await devices(engine, phone)
    assert (await register(client, me, phone)).status_code == 204
    [again] = await devices(engine, phone)

    assert first["id"] == again["id"]
    assert (again["platform"], again["email"]) == ("android", me["user"]["email"])
    assert again["last_seen_at"] >= first["last_seen_at"]


async def test_a_member_can_have_several_phones(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await signup(client)
    for platform in ("android", "ios"):
        assert (await register(client, me, token(), platform)).status_code == 204
    mine = [d for d in await devices(engine) if d["email"] == me["user"]["email"]]
    assert sorted(d["platform"] for d in mine) == ["android", "ios"]


@pytest.mark.parametrize(
    "body",
    [
        {"token": "not-a-token", "platform": "android"},
        {"token": "ExponentPushToken[]", "platform": "android"},
        {"token": "https://evil.example/ExponentPushToken[abcdefghij]", "platform": "android"},
        {"token": token(), "platform": "windows"},
        {"token": "ExponentPushToken[" + "a" * 300 + "]", "platform": "android"},
    ],
)
async def test_only_expo_tokens_are_accepted(client: httpx.AsyncClient, body: dict) -> None:
    me = await signup(client)
    response = await client.post(f"{API}/push/devices", headers=bearer(me), json=body)
    assert response.status_code == 422


async def test_a_phone_that_changes_accounts_moves_with_them(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    alice, bob = await signup(client), await signup(client)
    phone = token()
    await register(client, alice, phone)

    await register(client, bob, phone)  # Alice signed out without the app; Bob signed in

    [row] = await devices(engine, phone)
    assert row["email"] == bob["user"]["email"]


async def test_a_member_cant_remove_someone_elses_phone(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    alice, bob = await signup(client), await signup(client)
    phone = token()
    await register(client, bob, phone)

    response = await client.delete(f"{API}/push/devices/{phone}", headers=bearer(alice))

    assert response.status_code == 204  # no hint whether the token exists
    assert len(await devices(engine, phone)) == 1


async def test_signing_out_removes_the_phone(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await signup(client)
    phone = token()
    await register(client, me, phone)

    assert (
        await client.delete(f"{API}/push/devices/{phone}", headers=bearer(me))
    ).status_code == 204
    assert await devices(engine, phone) == []
    # Again, or a token never registered: still fine.
    assert (
        await client.delete(f"{API}/push/devices/{phone}", headers=bearer(me))
    ).status_code == 204


async def test_removing_a_phone_needs_sign_in(client: httpx.AsyncClient) -> None:
    assert (await client.delete(f"{API}/push/devices/{token()}")).status_code == 401


async def test_deleting_the_account_removes_its_phones(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await signup(client)
    phone = token()
    await register(client, me, phone)
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM users WHERE id = :u"), {"u": me["user"]["id"]})
    assert await devices(engine, phone) == []


# --- /push/test reaches phones -----------------------------------------------------


async def test_the_test_push_reaches_a_phone(
    client: httpx.AsyncClient, engine: AsyncEngine, vapid, expo: FakeExpo
) -> None:
    me = await signup(client)
    await detailed(client, me)
    phone = token()
    await register(client, me, phone)

    response = await client.post(f"{API}/push/test", headers=bearer(me), json={})

    assert response.status_code == 200, response.text
    [message] = expo.received(phone)
    assert message["title"] == "🎉 Test notification"
    assert message["data"] == {"type": "test", "url": "/settings"}
    assert (message["channelId"], message["sound"], message["priority"]) == (
        "reminders",
        "default",
        "high",
    )
    assert message["ttl"] == push.TTL_SECONDS
    # Its ticket waits for the receipt check.
    async with engine.connect() as conn:
        tickets = list(await conn.scalars(text("SELECT id FROM push_tickets")))
    assert expo.ticket_ids[0] in tickets


async def test_a_phone_push_is_discreet_by_default(
    client: httpx.AsyncClient, vapid, expo: FakeExpo
) -> None:
    me = await signup(client)
    phone = token()
    await register(client, me, phone)

    assert (await client.post(f"{API}/push/test", headers=bearer(me), json={})).status_code == 200

    [message] = expo.received(phone)
    assert (message["title"], message["body"]) == push_text.DISCREET["en"]
    assert message["data"]["url"] == "/settings"  # a tap still opens the right page


async def test_the_test_push_reaches_the_browser_and_every_phone(
    client: httpx.AsyncClient, vapid, service: FakePushService, expo: FakeExpo
) -> None:
    me = await signup(client)
    browser = Browser.unique()
    await subscribe(client, me, browser)
    phones = [token(), token()]
    for phone in phones:
        await register(client, me, phone)

    assert (await client.post(f"{API}/push/test", headers=bearer(me), json={})).status_code == 200

    assert len(service.received(browser)) == 1
    assert [len(expo.received(p)) for p in phones] == [1, 1]
    assert len([r for r in expo.requests if str(r.url) == expo_push.SEND_URL]) == 1  # one batch


async def test_a_gone_phone_is_removed(
    client: httpx.AsyncClient, engine: AsyncEngine, vapid, expo: FakeExpo
) -> None:
    me = await signup(client)
    phone = token()
    await register(client, me, phone)
    expo.errors[phone] = "DeviceNotRegistered"

    response = await client.post(f"{API}/push/test", headers=bearer(me), json={})

    assert response.status_code == 410
    assert await devices(engine, phone) == []


async def test_expo_is_retried_after_a_busy_answer(
    client: httpx.AsyncClient, vapid, expo: FakeExpo
) -> None:
    me = await signup(client)
    phone = token()
    await register(client, me, phone)
    expo.statuses = [429, 503]

    response = await client.post(f"{API}/push/test", headers=bearer(me), json={})

    assert response.status_code == 200
    assert len(expo.requests) == 3  # the same message, the third try taken
    assert len({m["to"] for m in expo.received(phone)}) == 1


async def test_when_expo_stays_down_the_phone_is_kept(
    client: httpx.AsyncClient, engine: AsyncEngine, vapid, expo: FakeExpo
) -> None:
    me = await signup(client)
    phone = token()
    await register(client, me, phone)
    expo.statuses = [500] * expo_push.TRIES

    response = await client.post(f"{API}/push/test", headers=bearer(me), json={})

    assert response.status_code == 502
    assert len(await devices(engine, phone)) == 1


async def test_the_access_token_is_sent_when_set(
    client: httpx.AsyncClient, vapid, expo: FakeExpo, monkeypatch: pytest.MonkeyPatch
) -> None:
    me = await signup(client)
    await register(client, me, token())
    monkeypatch.setattr(settings, "expo_access_token", "expo-test-token")

    assert (await client.post(f"{API}/push/test", headers=bearer(me), json={})).status_code == 200
    assert expo.requests[0].headers["authorization"] == "Bearer expo-test-token"


async def test_without_an_access_token_none_is_sent(
    client: httpx.AsyncClient, vapid, expo: FakeExpo
) -> None:
    me = await signup(client)
    await register(client, me, token())
    assert (await client.post(f"{API}/push/test", headers=bearer(me), json={})).status_code == 200
    assert "authorization" not in expo.requests[0].headers


async def test_the_admin_test_reaches_a_phone_only_member(
    client: httpx.AsyncClient, engine: AsyncEngine, vapid, expo: FakeExpo
) -> None:
    admin, member = await signup(client), await signup(client)
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO user_roles (user_id, role) VALUES (:u, 'admin')"),
            {"u": admin["user"]["id"]},
        )
    phone = token()
    await register(client, member, phone)

    users = await client.get(f"{API}/admin/push/users", headers=bearer(admin))
    row = next(u for u in users.json() if u["id"] == member["user"]["id"])
    assert row["subscribed"] is True
    response = await client.post(
        f"{API}/admin/push/test", headers=bearer(admin), json={"user_id": member["user"]["id"]}
    )
    assert response.status_code == 200, response.text
    assert len(expo.received(phone)) == 1


# --- the delivery path -------------------------------------------------------------


def _device(push_token: str | None = None) -> PushDevice:
    return PushDevice(id=uuid.uuid4(), user_id=uuid.uuid4(), token=push_token or token())


def _message(kind: str = "daily_reminder") -> dict:
    return push.notification("Title", "Body", "/check-in", {"type": kind, "streak": 2})


async def test_one_phone_taking_it_counts_as_sent(expo: FakeExpo) -> None:
    gone, fine = _device(), _device()
    expo.errors[gone.token] = "DeviceNotRegistered"
    recipient = delivery.Recipient(uuid.uuid4(), discreet=False, devices=[gone, fine])

    batch = await delivery.send([(recipient, _message())])

    assert batch.outcomes == [delivery.Outcome(sent=True, failed=False)]
    assert batch.gone_devices == {gone.id}
    assert [d for _, d in batch.tickets] == [fine.id]


async def test_every_channel_gone_is_neither_sent_nor_retried(expo: FakeExpo) -> None:
    phone = _device()
    expo.errors[phone.token] = "DeviceNotRegistered"
    recipient = delivery.Recipient(uuid.uuid4(), discreet=False, devices=[phone])

    [outcome] = (await delivery.send([(recipient, _message())])).outcomes

    assert outcome == delivery.Outcome(sent=False, failed=False)


async def test_a_refused_phone_is_retried_later(expo: FakeExpo) -> None:
    phone = _device()
    expo.errors[phone.token] = "MessageRateExceeded"
    recipient = delivery.Recipient(uuid.uuid4(), discreet=False, devices=[phone])

    batch = await delivery.send([(recipient, _message())])

    assert batch.outcomes == [delivery.Outcome(sent=False, failed=True)]
    assert batch.gone_devices == set()


async def test_the_browser_taking_it_is_enough(
    vapid, service: FakePushService, expo: FakeExpo
) -> None:
    browser = Browser.unique()
    keys = browser.subscription()["keys"]
    subscription = PushSubscription(
        id=uuid.uuid4(), endpoint=browser.endpoint, p256dh=keys["p256dh"], auth=keys["auth"]
    )
    phone = _device()
    expo.statuses = [500] * expo_push.TRIES
    recipient = delivery.Recipient(uuid.uuid4(), False, subscription, [phone])

    [outcome] = (await delivery.send([(recipient, _message())])).outcomes

    assert outcome == delivery.Outcome(sent=True, failed=False)
    assert len(service.received(browser)) == 1


async def test_more_than_a_hundred_phones_go_in_batches(expo: FakeExpo) -> None:
    recipients = [
        delivery.Recipient(uuid.uuid4(), discreet=False, devices=[_device()]) for _ in range(150)
    ]

    batch = await delivery.send([(r, _message()) for r in recipients])

    assert batch.sent == 150
    sizes = [len(httpx.Response(200, content=r.content).json()) for r in expo.requests]
    assert sizes == [100, 50]


@pytest.mark.parametrize(
    ("kind", "channel"),
    [
        ("daily_reminder", "reminders"),
        ("weekly_report", "reminders"),
        ("milestone_alert", "milestones"),
        ("proactive_intervention", "coach"),
        ("test", "reminders"),
        (None, "reminders"),
    ],
)
def test_each_kind_shows_in_its_android_channel(kind: str | None, channel: str) -> None:
    message = push.notification("t", "b", "/", {"type": kind} if kind else {})
    assert expo_push.payload(token(), message, discreet=False)["channelId"] == channel


# --- receipts in /cron/cleanup -----------------------------------------------------


@pytest.fixture
def cron(monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    monkeypatch.setattr(settings, "cron_secret", SECRET)
    return {"Authorization": f"Bearer {SECRET}"}


async def _ticket(engine: AsyncEngine, device_id, ticket_id: str, minutes_ago: int) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO push_tickets (id, device_id, created_at) VALUES (:i, :d, :at)"),
            {
                "i": ticket_id,
                "d": device_id,
                "at": datetime.now(UTC) - timedelta(minutes=minutes_ago),
            },
        )


async def _tickets(engine: AsyncEngine) -> set[str]:
    async with engine.connect() as conn:
        return set(await conn.scalars(text("SELECT id FROM push_tickets")))


async def test_cleanup_removes_phones_their_receipts_say_are_gone(
    client: httpx.AsyncClient, engine: AsyncEngine, cron: dict, expo: FakeExpo
) -> None:
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM push_tickets"))
    me = await signup(client)
    gone_phone, fine_phone = token(), token()
    for phone in (gone_phone, fine_phone):
        await register(client, me, phone)
    [gone_row], [fine_row] = await devices(engine, gone_phone), await devices(engine, fine_phone)
    await _ticket(engine, gone_row["id"], "t-gone", 30)
    await _ticket(engine, fine_row["id"], "t-ok", 30)
    await _ticket(engine, fine_row["id"], "t-pending", 30)  # Expo has no receipt yet
    await _ticket(engine, fine_row["id"], "t-fresh", 5)  # too soon to ask
    await _ticket(engine, fine_row["id"], "t-stale", 60 * 25)  # receipts are gone by now
    expo.receipts = {
        "t-gone": {"status": "error", "details": {"error": "DeviceNotRegistered"}},
        "t-ok": {"status": "ok"},
    }

    response = await client.post(f"{API}/cron/cleanup", headers=cron)

    assert response.status_code == 200, response.text
    assert (response.json()["push_receipts"], response.json()["push_devices_gone"]) == (2, 1)
    assert await devices(engine, gone_phone) == []
    assert len(await devices(engine, fine_phone)) == 1
    assert await _tickets(engine) == {"t-pending", "t-fresh"}
    [request] = [r for r in expo.requests if str(r.url) == expo_push.RECEIPTS_URL]
    asked = httpx.Response(200, content=request.content).json()["ids"]
    assert sorted(asked) == ["t-gone", "t-ok", "t-pending", "t-stale"]


async def test_cleanup_survives_expo_being_down(
    client: httpx.AsyncClient, engine: AsyncEngine, cron: dict, expo: FakeExpo
) -> None:
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM push_tickets"))
    me = await signup(client)
    phone = token()
    await register(client, me, phone)
    [row] = await devices(engine, phone)
    await _ticket(engine, row["id"], "t-later", 30)
    expo.statuses = [503] * expo_push.TRIES

    response = await client.post(f"{API}/cron/cleanup", headers=cron)

    assert response.status_code == 200
    assert response.json()["push_receipts"] == 0
    assert await _tickets(engine) == {"t-later"}  # tried again tomorrow
    assert len(await devices(engine, phone)) == 1

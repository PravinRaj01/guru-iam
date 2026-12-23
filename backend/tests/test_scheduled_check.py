"""POST /cron/proactive-check: the coach's check-in, every 4 hours, for users
with push on. The check itself is the dashboard's (test_proactive.py covers
the signals, scoring and cooldowns); these tests cover the run around it.

A run looks at every subscribed user, so each test starts with none."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import settings
from app.services import llm_gateway, push
from app.services.ai import proactive, scheduled_check
from tests.ai_fakes import FakeAI, chat
from tests.conftest import bearer
from tests.expo_fakes import FakeExpo, token
from tests.own_model_fakes import FakeEndpoint, save_model
from tests.push_fakes import API, Browser, FakePushService, subscribe
from tests.test_proactive import GEMINI, _check_in, _id, _old_intervention, _relapse, _user

RUN = f"{API}/cron/proactive-check"
SECRET = "test-cron-secret-0123456789abcdef"
REPLY = "Hi Sam, the urges sound loud today. Want to talk it through for a minute?"
LONG = (
    "Hi Sam. Two relapses close together can feel like starting over, but it isn't: "
    "you know more now about what sets things off. Can we talk about tonight?"
)


@pytest.fixture(autouse=True)
async def only_this_tests_users(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM push_subscriptions"))
        await conn.execute(text("DELETE FROM push_devices"))


@pytest.fixture
def run(client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch, vapid, service):
    monkeypatch.setattr(settings, "cron_secret", SECRET)

    async def go(**params: object) -> dict:
        response = await client.post(
            RUN, headers={"Authorization": f"Bearer {SECRET}"}, params=params
        )
        assert response.status_code == 200, response.text
        return response.json()

    return go


async def struggling(
    client: httpx.AsyncClient,
    engine: AsyncEngine,
    *,
    relapses: int = 0,
    prefs: dict | None = None,
    pseudonym: str = "Sam",
    discreet: bool = False,
) -> tuple[dict, Browser]:
    """A subscribed user with strong urges today: a score of 0.5. One relapse
    makes it urgent (0.85); two make it critical."""
    me = await _user(client, engine, preferences=prefs, pseudonym=pseudonym)
    await _check_in(engine, me, urge=9)
    for days_ago in (3, 40)[:relapses]:
        await _relapse(engine, me, days_ago)
    browser = Browser.unique()
    await subscribe(client, me, browser, discreet=discreet)
    return me, browser


async def _rows(engine: AsyncEngine, sql: str, me: dict) -> list[dict]:
    async with engine.connect() as conn:
        return [dict(r._mapping) for r in await conn.execute(text(sql), {"u": _id(me)})]


async def messages(engine: AsyncEngine, me: dict) -> list[dict]:
    return await _rows(
        engine,
        "SELECT c.id, c.title, m.role, m.content, m.metadata FROM conversations c "
        "JOIN chat_messages m ON m.conversation_id = c.id WHERE c.user_id = :u",
        me,
    )


async def interventions(engine: AsyncEngine, me: dict) -> list[dict]:
    return await _rows(
        engine,
        "SELECT id, message, trigger_type, was_acknowledged FROM ai_interventions "
        "WHERE user_id = :u",
        me,
    )


async def logs(engine: AsyncEngine, me: dict) -> list[dict]:
    """The run's log rows (saving an own model logs its connection test too)."""
    return await _rows(
        engine,
        "SELECT function_name, model_used, input_summary, response_summary, error_message, "
        "intervention_type FROM ai_observability_logs "
        "WHERE user_id = :u AND function_name LIKE 'proactive-check%'",
        me,
    )


async def subscriptions(engine: AsyncEngine, me: dict) -> list[str]:
    rows = await _rows(engine, "SELECT endpoint FROM push_subscriptions WHERE user_id = :u", me)
    return [r["endpoint"] for r in rows]


# --- access ----------------------------------------------------------------------
# (the secret: test_cron.py's test_cron_routes_need_the_secret)


async def test_without_push_keys_the_check_is_off(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "cron_secret", SECRET)
    response = await client.post(RUN, headers={"Authorization": f"Bearer {SECRET}"})
    assert response.status_code == 503


# --- the check-in ----------------------------------------------------------------


async def test_a_check_in_opens_a_conversation_and_the_push_links_to_it(
    client, engine, fake_ai: FakeAI, service: FakePushService, run
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    me, browser = await struggling(client, engine)

    assert await run() == {
        "checked": 1,
        "needed": 1,
        "created": 1,
        "without_model": 0,
        "sent": 1,
        "gone": 0,
        "failed": 0,
        "dry_run": False,
    }

    [message] = await messages(engine, me)
    assert message["title"] == "Recovery Coach Check-in"
    assert (message["role"], message["content"]) == ("assistant", REPLY)
    assert message["metadata"] == {
        "is_proactive_intervention": True,
        "intervention_type": "high_urges",
        "risk_score": 0.5,
    }
    [intervention] = await interventions(engine, me)
    assert intervention["message"] == REPLY
    assert intervention["trigger_type"] == "high_urges"
    assert intervention["was_acknowledged"] is False
    [log] = await logs(engine, me)
    assert log == {
        "function_name": "proactive-check-scheduled",
        "model_used": GEMINI,
        "input_summary": "high_urges",
        "response_summary": f"message, {len(REPLY)} chars",
        "error_message": None,
        "intervention_type": "high_urges",
    }

    [push] = service.received(browser)
    assert push["title"] == "💙 Thinking of You"
    assert push["body"] == REPLY
    assert push["url"] == f"/ai-agent?conversation={message['id']}"
    assert push["data"] == {
        "type": "proactive_intervention",
        "intervention_id": str(intervention["id"]),
        "conversation_id": str(message["id"]),
        "risk_score": 0.5,
        "is_critical": False,
    }

    # The bell (#143) links to the same conversation, without the coach's words
    # or the score.
    bell = (await client.get(f"{API}/notifications", headers=bearer(me))).json()
    assert bell["unread"] == 1
    [item] = bell["items"]
    assert item["type"] == "coach_check_in"
    assert item["url"] == push["url"]
    assert item["data"] == {"conversation_id": str(message["id"]), "critical": False}

    # The conversation opens on the coach's message in the app.
    opened = await client.get(f"{API}/conversations/{message['id']}/messages", headers=bearer(me))
    assert [m["content"] for m in opened.json()] == [REPLY]

    # Four hours on it's still unanswered: nothing new, and no model call.
    again = await run()
    assert (again["checked"], again["needed"], again["created"]) == (1, 0, 0)
    assert len(fake_ai.calls) == 1
    assert len(service.requests) == 1


@pytest.mark.parametrize(
    ("relapses", "title", "kind", "score"),
    [
        (0, "💙 Thinking of You", "high_urges", 0.5),
        (1, "💙 Recovery Check-in", "high_priority_check_in", 0.85),
        (2, "💙 We're Here for You", "critical_outreach", 1.0),
    ],
)
async def test_the_title_follows_how_serious_it_is(
    client, engine, fake_ai: FakeAI, service: FakePushService, run, relapses, title, kind, score
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    me, browser = await struggling(client, engine, relapses=relapses)
    await run()
    [push] = service.received(browser)
    assert push["title"] == title
    assert push["data"]["risk_score"] == score
    assert push["data"]["is_critical"] is (relapses == 2)
    assert (await logs(engine, me))[0]["intervention_type"] == kind


def test_the_notification_shows_the_start_of_the_message() -> None:
    assert scheduled_check.preview(REPLY) == REPLY
    exact = "x" * scheduled_check.PREVIEW_CHARS
    assert scheduled_check.preview(exact) == exact
    # Cut at the last whole word, without the punctuation before the cut.
    assert scheduled_check.preview("Hello there, " + "x" * 95) == "Hello there…"
    assert scheduled_check.preview(LONG) == (
        "Hi Sam. Two relapses close together can feel like starting over, but it isn't: "
        "you know more now…"
    )


# --- who is left out -------------------------------------------------------------


async def test_who_gets_no_check_in(client, engine, fake_ai: FakeAI, run) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    await struggling(client, engine, prefs={"proactive_enabled": False})
    no_push = await _user(client, engine)
    await _check_in(engine, no_push, urge=9)
    unanswered, _ = await struggling(client, engine)
    await _old_intervention(engine, unanswered, acknowledged=False, hours=30)
    cooling, _ = await struggling(client, engine)  # medium: 6 hours between
    await _old_intervention(engine, cooling, hours=2)
    doing_fine = await _user(client, engine)
    await subscribe(client, doing_fine, Browser.unique())

    body = await run()
    assert (body["checked"], body["needed"], body["created"]) == (3, 0, 0)
    assert fake_ai.calls == []
    assert await interventions(engine, no_push) == []


async def test_quiet_hours_count_to_the_minute_in_the_users_zone(
    client, engine, fake_ai: FakeAI, service: FakePushService, run
) -> None:
    """The old job read only the hour: quiet hours ending 07:30 ended at 07:00."""
    fake_ai.reply(GEMINI, chat(REPLY))
    zone = "Asia/Kuala_Lumpur"
    local = datetime.now(UTC).astimezone(ZoneInfo(zone))

    def quiet(start: timedelta, end: timedelta) -> dict:
        return {
            "timezone": zone,
            "quiet_hours_enabled": True,
            "quiet_hours_start": (local + start).strftime("%H:%M"),
            "quiet_hours_end": (local + end).strftime("%H:%M"),
        }

    _, asleep = await struggling(
        client, engine, prefs=quiet(timedelta(hours=-1), timedelta(hours=1))
    )
    _, awake = await struggling(
        client, engine, prefs=quiet(timedelta(hours=-8), timedelta(minutes=-1))
    )

    body = await run()
    assert (body["checked"], body["created"]) == (1, 1)
    assert service.received(asleep) == []
    assert len(service.received(awake)) == 1


async def test_a_dry_run_only_counts(
    client, engine, fake_ai: FakeAI, service: FakePushService, run
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    me, _ = await struggling(client, engine)
    body = await run(dry_run=True)
    assert body == {
        "checked": 1,
        "needed": 1,
        "created": 0,
        "without_model": 0,
        "sent": 0,
        "gone": 0,
        "failed": 0,
        "dry_run": True,
    }
    assert fake_ai.calls == []
    assert service.requests == []
    assert await interventions(engine, me) == []


async def test_a_check_in_made_meanwhile_isnt_doubled(
    client, engine, fake_ai: FakeAI, service: FakePushService, run, monkeypatch
) -> None:
    """The user opens the dashboard while the model is writing their message:
    the check runs again under the per-user lock before anything is saved."""
    fake_ai.reply(GEMINI, chat(REPLY))
    me, _ = await struggling(client, engine, relapses=2)  # saved first
    other, other_browser = await struggling(client, engine)
    write = scheduled_check._write

    async def and_the_dashboard(candidates, deadline) -> None:
        await write(candidates, deadline)
        made = await client.post(f"{API}/ai/proactive-check", headers=bearer(me))
        assert made.json()["needs_intervention"] is True

    monkeypatch.setattr(scheduled_check, "_write", and_the_dashboard)
    body = await run()
    assert (body["needed"], body["created"], body["sent"]) == (2, 1, 1)
    assert len(await interventions(engine, me)) == 1
    assert await messages(engine, me) == []
    # Giving that one up doesn't disturb the next user's.
    assert len(await interventions(engine, other)) == 1
    assert len(service.received(other_browser)) == 1


async def test_an_account_deleted_during_the_run_doesnt_stop_it(
    client, engine, fake_ai: FakeAI, service: FakePushService, run, monkeypatch
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    leaving, _ = await struggling(client, engine, relapses=2)  # saved first
    staying, staying_browser = await struggling(client, engine)
    write = scheduled_check._write

    async def and_one_leaves(candidates, deadline) -> None:
        await write(candidates, deadline)
        async with engine.begin() as conn:
            await conn.execute(text("DELETE FROM users WHERE id = :u"), {"u": _id(leaving)})

    monkeypatch.setattr(scheduled_check, "_write", and_one_leaves)
    body = await run()
    assert (body["needed"], body["created"], body["sent"]) == (2, 1, 1)
    assert len(service.received(staying_browser)) == 1
    assert len(await interventions(engine, staying)) == 1


# --- models ----------------------------------------------------------------------


async def test_a_users_own_model_writes_their_message(
    client, engine, endpoint: FakeEndpoint, fake_ai: FakeAI, run
) -> None:
    """Calls for several users run at once: each uses its own user's model."""
    fake_ai.reply(GEMINI, chat(REPLY))
    own, _ = await struggling(client, engine, pseudonym="Ana")
    assert (await save_model(client, own)).status_code == 200
    endpoint.requests.clear()
    endpoint.reply("Hi Ana, the urges sound loud today. I'm here if you want to talk.")
    shared, _ = await struggling(client, engine)

    body = await run()
    assert (body["created"], body["without_model"]) == (2, 0)
    [own_call] = endpoint.bodies()
    assert "checking in with Ana" in own_call["messages"][0]["content"]
    [(_, shared_call)] = fake_ai.calls
    assert "checking in with Sam" in shared_call["messages"][0]["content"]
    assert (await logs(engine, own))[0]["model_used"] == "own:my-model"
    assert (await logs(engine, shared))[0]["model_used"] == GEMINI


async def test_an_unreadable_key_gets_the_fixed_message_not_the_shared_models(
    client, engine, endpoint: FakeEndpoint, fake_ai: FakeAI, service, run, monkeypatch
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    me, browser = await struggling(client, engine)
    await save_model(client, me)
    endpoint.requests.clear()
    monkeypatch.setattr(settings, "ai_keys_secret", "another-secret-" + "b" * 32)

    body = await run()
    assert (body["created"], body["without_model"], body["sent"]) == (1, 1, 1)
    assert fake_ai.calls == []
    assert endpoint.requests == []
    assert service.received(browser)[0]["body"].startswith("Hey Sam, I noticed")
    [log] = await logs(engine, me)
    assert log["model_used"] is None
    assert log["error_message"]
    assert log["response_summary"] == "fixed answer: no model answered"


async def test_the_most_serious_go_first_within_the_time_for_models(
    client, engine, fake_ai: FakeAI, service: FakePushService, run, monkeypatch
) -> None:
    monkeypatch.setattr(scheduled_check, "AT_ONCE", 1)

    def slow() -> dict:
        llm_gateway._clock.now += scheduled_check.MODEL_SECONDS - 4  # fake_ai's clock
        return chat(LONG)

    fake_ai.reply(GEMINI, slow)
    calm, calm_browser = await struggling(client, engine, pseudonym="Ana")
    crisis, crisis_browser = await struggling(client, engine, relapses=2)

    body = await run()
    assert (body["needed"], body["created"], body["without_model"], body["sent"]) == (2, 2, 1, 2)
    assert len(fake_ai.calls) == 1
    assert service.received(crisis_browser)[0]["body"] == scheduled_check.preview(LONG)
    assert service.received(calm_browser)[0]["body"].startswith("Hey Ana, I noticed")
    [log] = await logs(engine, calm)
    assert "no time left" in log["error_message"]


async def test_one_users_failure_doesnt_stop_the_run(
    client, engine, fake_ai: FakeAI, run, monkeypatch
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    write_message = proactive.message

    async def breaks_for_ana(profile, assessment, deadline):
        if profile.pseudonym == "Ana":
            raise RuntimeError("something unexpected")
        return await write_message(profile, assessment, deadline)

    monkeypatch.setattr(proactive, "message", breaks_for_ana)
    ana, _ = await struggling(client, engine, pseudonym="Ana")
    sam, _ = await struggling(client, engine)

    body = await run()
    assert (body["created"], body["without_model"], body["sent"]) == (2, 1, 2)
    assert (await interventions(engine, ana))[0]["message"].startswith("Hey Ana, I noticed")
    assert (await interventions(engine, sam))[0]["message"] == REPLY
    assert (await logs(engine, ana))[0]["error_message"] == "something unexpected"


# --- delivery --------------------------------------------------------------------


async def test_gone_subscriptions_are_removed_and_failed_pushes_kept(
    client, engine, fake_ai: FakeAI, service: FakePushService, run
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    _, reached = await struggling(client, engine)
    gone, old_phone = await struggling(client, engine)
    down, unlucky = await struggling(client, engine)
    service.statuses = {old_phone.endpoint: 410, unlucky.endpoint: 503}

    body = await run()
    assert (body["created"], body["sent"], body["gone"], body["failed"]) == (3, 1, 1, 1)
    assert len(service.received(reached)) == 1
    assert await subscriptions(engine, gone) == []
    # A failed push isn't retried; the check-in shows on the dashboard anyway.
    assert await subscriptions(engine, down) == [unlucky.endpoint]
    assert len(await interventions(engine, down)) == 1


async def test_a_member_with_only_a_phone_gets_the_check_in_there(
    client, engine, fake_ai: FakeAI, service: FakePushService, run, expo: FakeExpo
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    me = await _user(client, engine, preferences={"discreet_notifications": False})
    await _check_in(engine, me, urge=9)
    phone = token()
    response = await client.post(
        f"{API}/push/devices", headers=bearer(me), json={"token": phone, "platform": "android"}
    )
    assert response.status_code == 204

    body = await run()

    assert (body["checked"], body["created"], body["sent"]) == (1, 1, 1)
    assert service.requests == []
    [message] = expo.received(phone)
    assert (message["title"], message["body"]) == ("💙 Thinking of You", REPLY)
    assert message["channelId"] == "coach"
    [conversation] = await messages(engine, me)
    assert message["data"]["url"] == f"/ai-agent?conversation={conversation['id']}"


async def test_a_discreet_check_in_push_hides_the_coachs_words(
    client, engine, fake_ai: FakeAI, service: FakePushService, run
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    me, browser = await struggling(client, engine, discreet=True)

    await run()

    [message] = service.received(browser)
    assert (message["title"], message["body"]) == (push.DISCREET_TITLE, push.DISCREET_BODY)
    assert REPLY[:20] not in str(message)
    [conversation] = await messages(engine, me)
    assert message["url"] == f"/ai-agent?conversation={conversation['id']}"

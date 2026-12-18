"""The proactive check: POST /ai/proactive-check and PATCH /ai/interventions/{id}.

Signals come from the user's own rows; a check-in is made only when the score
is high enough, at least one signal is more than inactivity, and the cooldown
has passed. A pending check-in is returned as it is, without a model call."""

import json
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.services.ai import proactive
from app.services.ai.proactive import RiskSignal
from tests.ai_fakes import FakeAI, chat
from tests.conftest import bearer, signup

API = "/api/v1"
CHECK = f"{API}/ai/proactive-check"
GEMINI = "gemini:gemini-3.5-flash-lite"
REPLY = "Hi Sam, it's been a few quiet days. A short walk or a quick check-in could help."
QUIET = {"needs_intervention": False}


# --- helpers ---------------------------------------------------------------------


def _ago(**delta: float) -> datetime:
    return datetime.now(UTC) - timedelta(**delta)


async def _sql(engine: AsyncEngine, statement: str, **params: object) -> None:
    async with engine.begin() as conn:
        await conn.execute(text(statement), params)


async def _user(
    client: httpx.AsyncClient,
    engine: AsyncEngine,
    *,
    age_days: float = 0,
    sober_days: float = 0,
    preferences: dict | None = None,
    language: str = "en",
    pseudonym: str = "Sam",
) -> dict:
    """A signed-up user whose account is `age_days` old."""
    session = await signup(client)
    await _sql(
        engine,
        "UPDATE profiles SET created_at = :created, sobriety_start_date = :sober, "
        "pseudonym = :pseudonym, preferred_language = :language, "
        "notification_preferences = notification_preferences || CAST(:prefs AS jsonb) "
        "WHERE id = :id",
        created=_ago(days=age_days),
        sober=_ago(days=sober_days),
        language=language,
        pseudonym=pseudonym,
        prefs=json.dumps(preferences or {}),
        id=session["user"]["id"],
    )
    return session


def _id(session: dict) -> str:
    return session["user"]["id"]


async def _check_in(
    engine: AsyncEngine, user: dict, *, mood: str = "good", urge: int | None = None, **ago: float
) -> None:
    await _sql(
        engine,
        "INSERT INTO check_ins (id, user_id, mood, urge_intensity, created_at) "
        "VALUES (:id, :user, :mood, :urge, :at)",
        id=uuid.uuid4(),
        user=_id(user),
        mood=mood,
        urge=urge,
        at=_ago(**(ago or {"minutes": 5})),
    )


async def _chat(engine: AsyncEngine, user: dict) -> None:
    await _sql(
        engine,
        "INSERT INTO chat_messages (id, user_id, role, content) VALUES (:id, :user, 'user', 'hi')",
        id=uuid.uuid4(),
        user=_id(user),
    )


async def _journal(
    engine: AsyncEngine, user: dict, sentiment: dict | None = None, *, days_ago: float = 0
) -> None:
    await _sql(
        engine,
        "INSERT INTO journal_entries (id, user_id, content, sentiment, created_at) "
        "VALUES (:id, :user, 'entry', CAST(:sentiment AS jsonb), :at)",
        id=uuid.uuid4(),
        user=_id(user),
        sentiment=json.dumps(sentiment) if sentiment is not None else None,
        at=_ago(days=days_ago),
    )


async def _relapse(
    engine: AsyncEngine, user: dict, days_ago: float, *, logged_days_ago: float = 0
) -> None:
    """A relapse on `days_ago`, entered in the app `logged_days_ago`."""
    await _sql(
        engine,
        "INSERT INTO relapses (id, user_id, relapse_date, created_at) "
        "VALUES (:id, :user, :at, :logged)",
        id=uuid.uuid4(),
        user=_id(user),
        at=_ago(days=days_ago),
        logged=_ago(days=logged_days_ago),
    )


async def _reading(
    engine: AsyncEngine, user: dict, *, stress: int | None = None, sleep: float | None = None
) -> None:
    await _sql(
        engine,
        "INSERT INTO biometric_logs (id, user_id, stress_level, sleep_hours) "
        "VALUES (:id, :user, :stress, :sleep)",
        id=uuid.uuid4(),
        user=_id(user),
        stress=stress,
        sleep=sleep,
    )


async def _old_intervention(
    engine: AsyncEngine, user: dict, *, acknowledged: bool = True, **ago: float
) -> None:
    await _sql(
        engine,
        "INSERT INTO ai_interventions (id, user_id, trigger_type, message, was_acknowledged, "
        "created_at) VALUES (:id, :user, 'missed_check_ins', 'earlier', :ack, :at)",
        id=uuid.uuid4(),
        user=_id(user),
        ack=acknowledged,
        at=_ago(**ago),
    )


async def _signals(engine: AsyncEngine, user: dict) -> set[str]:
    from app.models.profile import Profile

    async with AsyncSession(engine) as db:
        uid = uuid.UUID(_id(user))
        profile = await db.get(Profile, uid)
        return {s.type for s in await proactive.collect_signals(db, uid, profile)}


async def _logs(engine: AsyncEngine, user: dict) -> list[dict]:
    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT function_name, model_used, input_summary, response_summary, "
                "error_message, intervention_triggered, intervention_type "
                "FROM ai_observability_logs WHERE user_id = :id"
            ),
            {"id": _id(user)},
        )
        return [dict(r._mapping) for r in rows]


def _system(fake: FakeAI) -> str:
    return fake.calls[-1][1]["messages"][0]["content"]


# --- access ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("method", "path"),
    [("POST", "/ai/proactive-check"), ("PATCH", f"/ai/interventions/{uuid.uuid4()}")],
)
async def test_routes_need_sign_in(client: httpx.AsyncClient, method: str, path: str) -> None:
    assert (await client.request(method, f"{API}{path}", json={})).status_code == 401


# --- signals ---------------------------------------------------------------------


async def test_a_new_account_has_no_inactivity_signals(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    me = await _user(client, engine)
    response = await client.post(CHECK, headers=bearer(me))
    assert response.json() == {**QUIET, "risk_score": 0.0, "signals_detected": 0}
    assert fake_ai.calls == []


async def test_inactivity_counts_once_the_account_is_old_enough(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    two_and_a_half = await _user(client, engine, age_days=2.5)
    assert await _signals(engine, two_and_a_half) == {"missed_check_ins"}
    week_old = await _user(client, engine, age_days=7)
    assert await _signals(engine, week_old) == {
        "missed_check_ins",
        "chat_inactivity",
        "journal_inactivity",
    }


async def test_not_chatting_or_journaling_alone_opens_no_check_in(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    """0.25 + 0.2 crossed the old 0.4 line for anyone who checks in daily but
    never uses the coach or the journal."""
    me = await _user(client, engine, age_days=10)
    await _check_in(engine, me)
    response = (await client.post(CHECK, headers=bearer(me))).json()
    assert response == {**QUIET, "risk_score": 0.45, "signals_detected": 2}
    assert fake_ai.calls == []


async def test_activity_clears_the_inactivity_signals(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await _user(client, engine, age_days=10)
    await _check_in(engine, me)
    await _chat(engine, me)
    await _journal(engine, me)
    assert await _signals(engine, me) == set()


async def test_low_moods_and_urges(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    me = await _user(client, engine)
    for mood, hours in (("good", 30), ("struggling", 3), ("difficult", 2), ("struggling", 1)):
        await _check_in(engine, me, mood=mood, urge=8, hours=hours)
    assert await _signals(engine, me) == {"declining_mood", "high_urges"}

    moderate = await _user(client, engine)
    await _check_in(engine, moderate, urge=5)
    await _check_in(engine, moderate, urge=6)
    assert await _signals(engine, moderate) == {"moderate_urges"}


async def test_readings_without_a_value_dont_count_as_zero(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    """The Edge Function averaged a missing sleep value as 0 hours, so a
    stress-only reading read as poor sleep."""
    me = await _user(client, engine)
    await _reading(engine, me, stress=9)
    await _reading(engine, me, sleep=7.5)
    assert await _signals(engine, me) == {"high_stress"}

    tired = await _user(client, engine)
    await _reading(engine, tired, stress=3, sleep=4)
    assert await _signals(engine, tired) == {"poor_sleep"}


async def test_relapses(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    me = await _user(client, engine)
    await _relapse(engine, me, days_ago=10)
    assert await _signals(engine, me) == {"recent_relapse"}
    await _relapse(engine, me, days_ago=60)
    assert await _signals(engine, me) == {"recent_relapse", "multiple_relapses"}

    older = await _user(client, engine)
    await _relapse(engine, older, days_ago=45)
    await _relapse(engine, older, days_ago=80)
    assert await _signals(engine, older) == {"multiple_relapses"}


async def test_a_relapse_gets_one_check_in(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    """Two relapses are critical, which skips the frequency cooldown: counted
    again on every visit, they meant a check-in every hour for 90 days."""
    me = await _user(client, engine)
    await _relapse(engine, me, days_ago=5, logged_days_ago=5)
    await _relapse(engine, me, days_ago=40, logged_days_ago=40)
    await _old_intervention(engine, me, days=4)  # the check-in after them
    assert await _signals(engine, me) == set()

    await _relapse(engine, me, days_ago=1)  # a new one counts again
    assert await _signals(engine, me) == {"recent_relapse", "multiple_relapses"}


async def test_old_journal_entries_dont_count(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await _user(client, engine)
    await _journal(engine, me, {"label": "negative", "score": 0.9}, days_ago=9)
    await _journal(engine, me, {"label": "negative", "score": 0.8}, days_ago=8)
    assert await _signals(engine, me) == set()
    await _journal(engine, me, {"label": "negative", "score": 0.7}, days_ago=1)
    await _journal(engine, me, {"label": "negative", "score": 0.7})
    assert await _signals(engine, me) == {"journal_sentiment_decline"}


async def test_negative_journal_entries_by_label_and_the_old_shape(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await _user(client, engine)
    await _journal(engine, me, {"label": "positive", "score": 0.7})
    await _journal(engine, me, {"label": "negative", "score": 0.9})
    await _journal(engine, me, {"overall": "negative"})
    assert await _signals(engine, me) == {"journal_sentiment_decline"}

    mixed = await _user(client, engine)
    await _journal(engine, mixed, {"label": "negative", "score": 0.9})
    await _journal(engine, mixed, None)
    await _journal(engine, mixed, {"label": "neutral", "score": 0.5})
    assert await _signals(engine, mixed) == set()


async def test_a_milestone_alone_opens_no_check_in(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    me = await _user(client, engine, sober_days=6)
    assert await _signals(engine, me) == {"milestone_approaching"}
    assert (await client.post(CHECK, headers=bearer(me))).json()["needs_intervention"] is False
    assert fake_ai.calls == []


# --- scoring ---------------------------------------------------------------------


def _signal(kind: str, severity: str, weight: float) -> RiskSignal:
    return RiskSignal(kind, severity, weight, kind)  # type: ignore[arg-type]


def test_the_most_serious_signal_leads() -> None:
    assessment = proactive.assess(
        [
            _signal("missed_check_ins", "medium", 0.3),
            _signal("high_urges", "high", 0.5),
            _signal("multiple_relapses", "critical", 0.5),
            _signal("recent_relapse", "high", 0.35),
        ]
    )
    assert assessment.primary and assessment.primary.type == "multiple_relapses"
    assert assessment.score == 1.0
    assert assessment.kind == "critical_outreach"

    by_weight = proactive.assess(
        [_signal("chat_inactivity", "medium", 0.25), _signal("missed_check_ins", "medium", 0.3)]
    )
    assert by_weight.primary and by_weight.primary.type == "missed_check_ins"


def test_only_risk_makes_a_check_in_urgent() -> None:
    inactive = proactive.assess(
        [
            _signal("missed_check_ins", "medium", 0.3),
            _signal("chat_inactivity", "medium", 0.25),
            _signal("journal_inactivity", "low", 0.2),
        ]
    )
    assert inactive.score == 0.75
    assert inactive.needed and not inactive.urgent
    assert inactive.kind == "missed_check_ins"

    struggling = proactive.assess(
        [_signal("high_urges", "high", 0.5), _signal("high_stress", "high", 0.4)]
    )
    assert struggling.urgent
    assert struggling.kind == "high_priority_check_in"


def test_one_high_signal_is_enough() -> None:
    assessment = proactive.assess([_signal("high_stress", "high", 0.4)])
    assert assessment.needed
    assert not proactive.assess([_signal("moderate_urges", "medium", 0.25)]).needed


def test_settings_that_arent_an_object_mean_the_defaults() -> None:
    from app.models.profile import Profile

    for raw in (None, [], "on", 3):
        profile = Profile(notification_preferences=raw)
        assert proactive.enabled(profile) is True
        assert proactive.frequency(profile) == "medium"


def test_suggested_actions() -> None:
    def actions(*kinds: str) -> list[str]:
        return proactive.suggested_actions([_signal(k, "medium", 0.1) for k in kinds])

    assert actions("high_urges", "missed_check_ins", "journal_inactivity") == [
        "try_coping_tool",
        "do_check_in",
        "write_journal",
    ]
    assert actions("recent_relapse", "chat_inactivity") == ["talk_to_coach"]
    assert actions("poor_sleep", "journal_sentiment_decline") == [
        "try_meditation",
        "write_journal",
    ]
    assert actions("milestone_approaching") == ["talk_to_coach", "do_check_in"]


def test_replies_are_cleaned_for_the_dialog() -> None:
    assert proactive._usable('"**Hey Sam**, you are doing well.\n- Take a walk"') == (
        "Hey Sam, you are doing well.\nTake a walk"
    )
    assert proactive._usable("ok") is None


# --- the route -------------------------------------------------------------------


async def test_a_check_in_is_made_logged_and_then_returned(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    me = await _user(client, engine, age_days=5)

    body = (await client.post(CHECK, headers=bearer(me))).json()
    assert body["needs_intervention"] is True
    assert body["risk_score"] == 0.75
    assert [s["type"] for s in body["risk_signals"]] == [
        "missed_check_ins",
        "chat_inactivity",
        "journal_inactivity",
    ]
    intervention = body["intervention"]
    assert intervention["message"] == REPLY
    assert intervention["trigger_type"] == "missed_check_ins"
    assert intervention["suggested_actions"] == ["talk_to_coach", "do_check_in", "write_journal"]
    assert intervention["was_acknowledged"] is False

    system = _system(fake_ai)
    assert "checking in with Sam" in system
    assert "haven't done a daily check-in" in system
    assert "hard stretch" not in system  # inactivity alone isn't urgent
    assert "Bahasa Melayu" not in system

    [log] = await _logs(engine, me)
    assert log["function_name"] == "proactive-check"
    assert log["model_used"] == GEMINI
    assert log["input_summary"] == "missed_check_ins, chat_inactivity, journal_inactivity"
    assert log["response_summary"] == f"message, {len(REPLY)} chars"
    assert log["intervention_triggered"] is True
    assert log["intervention_type"] == "missed_check_ins"

    again = (await client.post(CHECK, headers=bearer(me))).json()
    assert again == {
        "needs_intervention": True,
        "intervention": intervention,
        "is_existing": True,
    }
    assert len(fake_ai.calls) == 1
    assert len(await _logs(engine, me)) == 1


async def test_answering_starts_the_cooldown(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    """The old route made a new check-in, and a model call, 5 minutes after
    the last one was dismissed."""
    fake_ai.reply(GEMINI, chat(REPLY))
    me = await _user(client, engine, age_days=5)
    made = (await client.post(CHECK, headers=bearer(me))).json()["intervention"]

    answered = await client.patch(
        f"{API}/ai/interventions/{made['id']}",
        headers=bearer(me),
        json={"action_taken": "dismissed"},
    )
    assert answered.status_code == 200, answered.text
    assert (await client.post(CHECK, headers=bearer(me))).json()["needs_intervention"] is False
    assert len(fake_ai.calls) == 1


@pytest.mark.parametrize(
    ("frequency", "hours_ago", "makes_one"),
    [
        ("medium", 2, False),
        ("medium", 7, True),
        ("low", 7, False),
        ("low", 25, True),
        ("high", 0.5, False),
        ("high", 2, True),
        ("unknown", 2, False),  # treated as medium
    ],
)
async def test_frequency_cooldowns(
    client: httpx.AsyncClient,
    engine: AsyncEngine,
    fake_ai: FakeAI,
    frequency: str,
    hours_ago: float,
    makes_one: bool,
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    me = await _user(client, engine, preferences={"proactive_frequency": frequency})
    await _old_intervention(engine, me, hours=hours_ago)
    await _check_in(engine, me, urge=6)
    await _check_in(engine, me, urge=5)
    await _reading(engine, me, sleep=4)  # moderate urges + poor sleep: 0.55, not urgent
    body = (await client.post(CHECK, headers=bearer(me))).json()
    assert body["needs_intervention"] is makes_one
    assert len(fake_ai.calls) == int(makes_one)


@pytest.mark.parametrize(("hours_ago", "makes_one"), [(0.5, False), (2, True)])
async def test_urgent_risk_skips_the_frequency_cooldown_but_not_the_hour(
    client: httpx.AsyncClient,
    engine: AsyncEngine,
    fake_ai: FakeAI,
    hours_ago: float,
    makes_one: bool,
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    me = await _user(client, engine, preferences={"proactive_frequency": "low"})
    await _old_intervention(engine, me, hours=hours_ago)
    await _relapse(engine, me, days_ago=3)
    await _relapse(engine, me, days_ago=40)
    body = (await client.post(CHECK, headers=bearer(me))).json()
    assert body["needs_intervention"] is makes_one
    if makes_one:
        assert body["intervention"]["trigger_type"] == "multiple_relapses"
        assert "more than one relapse" in _system(fake_ai)


async def test_inactivity_waits_for_the_frequency_cooldown(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    me = await _user(client, engine, age_days=10)
    await _old_intervention(engine, me, hours=2)
    body = (await client.post(CHECK, headers=bearer(me))).json()
    assert body == {**QUIET, "risk_score": 0.75, "signals_detected": 3}
    assert fake_ai.calls == []


@pytest.mark.parametrize(("days_ago", "shown"), [(1, True), (4, False)])
async def test_old_unanswered_check_ins_arent_shown(
    client: httpx.AsyncClient, engine: AsyncEngine, days_ago: float, shown: bool
) -> None:
    me = await _user(client, engine)
    await _old_intervention(engine, me, acknowledged=False, days=days_ago)
    body = (await client.post(CHECK, headers=bearer(me))).json()
    assert body["needs_intervention"] is shown
    assert body.get("is_existing") is (True if shown else None)


async def test_turned_off_in_settings(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    me = await _user(client, engine, age_days=5, preferences={"proactive_enabled": False})
    await _old_intervention(engine, me, acknowledged=False, hours=30)
    body = (await client.post(CHECK, headers=bearer(me))).json()
    assert body == {**QUIET, "risk_score": 0.0, "signals_detected": 0}
    assert fake_ai.calls == []


async def test_without_ai_the_fixed_message_stands_in(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await _user(client, engine, age_days=5)
    body = (await client.post(CHECK, headers=bearer(me))).json()
    assert body["intervention"]["message"].startswith("Hey Sam, I noticed")
    [log] = await _logs(engine, me)
    assert log["response_summary"] == "fixed answer: no model answered"
    assert log["error_message"]


async def test_anonymous_isnt_used_as_a_name(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    me = await _user(client, engine, age_days=5, pseudonym="Anonymous")
    body = (await client.post(CHECK, headers=bearer(me))).json()
    assert body["intervention"]["message"].startswith("Hey Friend, I noticed")


async def test_the_users_language_is_used(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    fake_ai.reply(GEMINI, chat("Hai Sam, jom buat check-in sekejap hari ini, ya."))
    me = await _user(client, engine, language="ms")
    await _check_in(engine, me, urge=9)
    assert (await client.post(CHECK, headers=bearer(me))).json()["needs_intervention"]
    assert "Bahasa Melayu" in _system(fake_ai)


async def test_one_check_at_a_time(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    me = await _user(client, engine)
    uid = uuid.UUID(_id(me))
    async with AsyncSession(engine) as first, AsyncSession(engine) as second:
        assert await proactive.claim(first, uid)
        assert not await proactive.claim(second, uid)
        await first.rollback()
        assert await proactive.claim(second, uid)


# --- answering -------------------------------------------------------------------


async def test_answering_sets_what_the_user_did(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    me = await _user(client, engine, age_days=5)
    made = (await client.post(CHECK, headers=bearer(me))).json()["intervention"]
    url = f"{API}/ai/interventions/{made['id']}"

    first = (
        await client.patch(url, headers=bearer(me), json={"action_taken": "write_journal"})
    ).json()
    assert first["was_acknowledged"] is True
    assert first["action_taken"] == "write_journal"
    assert first["acknowledged_at"]

    second = (await client.patch(url, headers=bearer(me), json={"was_helpful": True})).json()
    assert second["was_helpful"] is True
    assert second["action_taken"] == "write_journal"  # left as it was
    assert second["acknowledged_at"] == first["acknowledged_at"]

    bad = await client.patch(url, headers=bearer(me), json={"action_taken": "delete_account"})
    assert bad.status_code == 422


async def test_another_users_check_in_is_404(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    fake_ai.reply(GEMINI, chat(REPLY))
    owner = await _user(client, engine, age_days=5)
    made = (await client.post(CHECK, headers=bearer(owner))).json()["intervention"]
    other = await signup(client)

    response = await client.patch(
        f"{API}/ai/interventions/{made['id']}",
        headers=bearer(other),
        json={"action_taken": "dismissed"},
    )
    assert response.status_code == 404
    still = (await client.post(CHECK, headers=bearer(owner))).json()
    assert still["is_existing"] is True
    assert still["intervention"]["was_acknowledged"] is False

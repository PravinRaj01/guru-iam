"""/wearables/phone/{platform}: the app's Health Connect and HealthKit sync (#249).

Each member sees and changes only their own link and readings; a new link
needs an AI choice (#106); one row per local day and platform."""

import uuid
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.api.routers.wearables import NEEDS_AI_CHOICE, PHONE_NOT_CONNECTED
from tests.conftest import bearer, signup

API = "/api/v1"
LINK = f"{API}/wearables/phone/health_connect"
DAYS = f"{LINK}/days"
LOGS = f"{API}/biometric-logs"


def _today(zone: str = "UTC") -> datetime:
    return datetime.now(ZoneInfo(zone))


def _day(offset: int = 0, zone: str = "UTC") -> str:
    return (_today(zone).date() - timedelta(days=offset)).isoformat()


async def _connect(client: httpx.AsyncClient, session: dict, *, consent: bool = True) -> dict:
    response = await client.put(LINK, headers=bearer(session), json={"ai_consent": consent})
    assert response.status_code == 200, response.text
    return response.json()


async def _send(client: httpx.AsyncClient, session: dict, *days: dict) -> httpx.Response:
    return await client.post(DAYS, headers=bearer(session), json={"days": list(days)})


@pytest.mark.parametrize(
    ("method", "path"),
    [("GET", LINK), ("PUT", LINK), ("DELETE", LINK), ("POST", DAYS)],
)
async def test_needs_sign_in(client: httpx.AsyncClient, method: str, path: str) -> None:
    assert (await client.request(method, path)).status_code == 401


async def test_unknown_platform_is_refused(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    response = await client.get(f"{API}/wearables/phone/fitbit", headers=bearer(session))
    assert response.status_code == 422


async def test_connecting_needs_an_ai_choice(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    assert (await client.get(LINK, headers=bearer(session))).json()["connected"] is False

    refused = await client.put(LINK, headers=bearer(session), json={"ai_consent": False})
    assert (refused.status_code, refused.json()["detail"]) == (400, NEEDS_AI_CHOICE)

    link = await _connect(client, session)
    assert link["connected"] is True
    assert link["ai_consent_at"] is not None and link["ai_uses_readings"] is True

    # Changing the choice later keeps the link.
    changed = await _connect(client, session, consent=False)
    assert changed["connected"] is True
    assert (changed["ai_consent_at"], changed["ai_uses_readings"]) == (None, False)


async def test_own_model_connects_without_consent(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    session = await signup(client)
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO user_ai_models (user_id, base_url, api_key_encrypted, key_hint, "
                "chat_model, checked_at) VALUES (:user, 'https://example.com/v1', 'x', '', 'm', "
                "now())"
            ),
            {"user": session["user"]["id"]},
        )
    link = await _connect(client, session, consent=False)
    assert (link["connected"], link["ai_uses_readings"]) == (True, True)


async def test_days_need_a_link(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    response = await _send(client, session, {"day": _day(), "steps": 100})
    assert (response.status_code, response.json()["detail"]) == (404, PHONE_NOT_CONNECTED)


async def test_saves_one_row_per_day_and_updates_it(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    await _connect(client, session)

    first = await _send(
        client,
        session,
        {"day": _day(1), "steps": 4000, "sleep_hours": 7.25, "heart_rate": 61, "hrv": 42},
        {"day": _day(0), "steps": 1200},
        {"day": _day(2)},  # nothing that day: no row
    )
    assert first.status_code == 200, first.text
    body = first.json()
    assert [r["steps"] for r in body["saved"]] == [4000, 1200]
    yesterday = body["saved"][0]
    assert yesterday["source"] == "health_connect"
    assert (yesterday["sleep_hours"], yesterday["heart_rate"], yesterday["hrv"]) == (7.25, 61, 42)
    assert datetime.fromisoformat(yesterday["logged_at"]).date().isoformat() == _day(1)
    assert datetime.fromisoformat(body["saved"][1]["logged_at"]) <= datetime.now(UTC)

    # Later the same day: more steps, the same row.
    again = await _send(client, session, {"day": _day(0), "steps": 5300})
    assert again.json()["saved"][0]["id"] == body["saved"][1]["id"]
    rows = (await client.get(LOGS, headers=bearer(session))).json()
    assert sorted(r["steps"] for r in rows) == [4000, 5300]

    link = (await client.get(LINK, headers=bearer(session))).json()
    assert link["last_synced_at"] == again.json()["last_synced_at"]


async def test_days_follow_the_profile_time_zone(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    zone = "Pacific/Kiritimati"  # UTC+14, so its day often isn't UTC's
    response = await client.patch(
        f"{API}/profiles/me",
        headers=bearer(session),
        json={"notification_preferences": {"timezone": zone}},
    )
    assert response.status_code == 200, response.text
    await _connect(client, session)

    saved = (await _send(client, session, {"day": _day(1, zone), "steps": 10})).json()["saved"]
    logged = datetime.fromisoformat(saved[0]["logged_at"]).astimezone(ZoneInfo(zone))
    assert logged.date().isoformat() == _day(1, zone)


@pytest.mark.parametrize(
    "days",
    [
        [{"day": _day(31), "steps": 1}],  # too old
        [{"day": _day(-2), "steps": 1}],  # too far ahead
        [{"day": _day(0), "steps": 1}, {"day": _day(0), "steps": 2}],  # the same day twice
        [{"day": _day(n), "steps": 1} for n in range(15)],  # more than 14
        [],
        [{"day": _day(0), "steps": -1}],
        [{"day": _day(0), "heart_rate": 300}],
        [{"day": _day(0), "sleep_hours": 25}],
        [{"day": _day(0), "stress_level": 3}],  # not something a phone sends
        [{"day": _day(0), "source": "manual"}],
    ],
)
async def test_rejects_bad_days(client: httpx.AsyncClient, days: list[dict]) -> None:
    session = await signup(client)
    await _connect(client, session)
    response = await client.post(DAYS, headers=bearer(session), json={"days": days})
    assert response.status_code == 422, response.text


async def test_links_and_readings_are_private(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)
    await _connect(client, alice)
    await _send(client, alice, {"day": _day(), "steps": 777})

    assert (await client.get(LINK, headers=bearer(bob))).json()["connected"] is False
    assert (await client.get(LOGS, headers=bearer(bob))).json() == []
    # Bob has no link of his own, so he can't write, and his delete leaves Alice's.
    assert (await _send(client, bob, {"day": _day(), "steps": 1})).status_code == 404
    assert (await client.delete(LINK, headers=bearer(bob))).status_code == 204
    assert (await client.get(LINK, headers=bearer(alice))).json()["connected"] is True


async def test_platforms_are_separate(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    await _connect(client, session)
    kit = await client.get(f"{API}/wearables/phone/healthkit", headers=bearer(session))
    assert kit.json()["connected"] is False


async def test_disconnect_keeps_the_readings(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    await _connect(client, session)
    await _send(client, session, {"day": _day(), "steps": 321})

    assert (await client.delete(LINK, headers=bearer(session))).status_code == 204
    assert (await client.get(LINK, headers=bearer(session))).json()["connected"] is False
    assert [r["steps"] for r in (await client.get(LOGS, headers=bearer(session))).json()] == [321]
    assert (await client.delete(LINK, headers=bearer(session))).status_code == 204


async def test_starting_over_removes_the_link(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    await _connect(client, session)
    await _send(client, session, {"day": _day(), "steps": 5})

    response = await client.post(f"{API}/profiles/me/reset", headers=bearer(session))
    assert response.status_code == 200, response.text
    assert (await client.get(LINK, headers=bearer(session))).json()["connected"] is False
    assert (await client.get(LOGS, headers=bearer(session))).json() == []


async def test_deleting_the_account_removes_the_link(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    session = await signup(client)
    await _connect(client, session)
    assert (await client.delete(f"{API}/auth/me", headers=bearer(session))).status_code == 204
    async with engine.connect() as conn:
        left = await conn.scalar(
            text("SELECT count(*) FROM phone_health_links WHERE user_id = :user"),
            {"user": uuid.UUID(session["user"]["id"])},
        )
    assert left == 0

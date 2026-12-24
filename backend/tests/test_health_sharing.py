"""Device readings (Google Health, and Health Connect or HealthKit from #249)
reach an AI prompt only with the user's consent on that connection or their
own model (#106). Readings the user typed in always count."""

import json
import uuid
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.api.routers.ai import READINGS_NOT_SHARED
from app.models.profile import Profile
from app.models.wearables import BiometricLog
from app.services import health_sharing
from app.services.ai import proactive
from app.services.ai.tools.base import ToolContext
from app.services.ai.tools.data import _biometrics
from tests.ai_fakes import FakeAI, chat
from tests.conftest import bearer, signup

API = "/api/v1"
GEMINI = "gemini:gemini-3.5-flash-lite"
ANALYSIS = {
    "insights": [{"title": "Steady", "description": "All fine.", "severity": "Low"}],
    "recommendations": ["Keep going"],
    "correlations": [],
    "risk_level": "low",
}


async def _sql(engine: AsyncEngine, statement: str, **params: object) -> None:
    async with engine.begin() as conn:
        await conn.execute(text(statement), params)


async def _reading(
    engine: AsyncEngine,
    user_id: str,
    source: str,
    *,
    heart_rate: int | None = None,
    stress: int | None = None,
    minutes_ago: int = 60,
) -> str:
    reading_id = str(uuid.uuid4())
    await _sql(
        engine,
        "INSERT INTO biometric_logs (id, user_id, source, heart_rate, stress_level, logged_at) "
        "VALUES (:id, :user, :source, :hr, :stress, :at)",
        id=reading_id,
        user=user_id,
        source=source,
        hr=heart_rate,
        stress=stress,
        at=datetime.now(UTC) - timedelta(minutes=minutes_ago),
    )
    return reading_id


async def _connection(engine: AsyncEngine, user_id: str, *, consent: bool) -> None:
    await _sql(
        engine,
        "INSERT INTO health_connections (user_id, refresh_token_enc, ai_consent_at) "
        "VALUES (:user, 'not-a-real-token', :consent)",
        user=user_id,
        consent=datetime.now(UTC) if consent else None,
    )


async def _own_model(engine: AsyncEngine, user_id: str) -> None:
    await _sql(
        engine,
        "INSERT INTO user_ai_models (user_id, base_url, api_key_encrypted, key_hint, "
        "chat_model, checked_at) VALUES (:user, 'https://example.com/v1', 'x', '', 'm', now())",
        user=user_id,
    )


async def _allowed(engine: AsyncEngine, user_id: str) -> bool:
    async with AsyncSession(engine) as db:
        return await health_sharing.ai_may_use_google(db, uuid.UUID(user_id))


async def test_who_may_send_google_readings_to_the_ai(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    nothing, refused, agreed, own = [(await signup(client))["user"]["id"] for _ in range(4)]
    await _connection(engine, refused, consent=False)
    await _connection(engine, agreed, consent=True)
    await _connection(engine, own, consent=False)
    await _own_model(engine, own)

    assert await _allowed(engine, nothing) is False
    assert await _allowed(engine, refused) is False
    assert await _allowed(engine, agreed) is True
    assert await _allowed(engine, own) is True


async def test_analysis_leaves_out_google_readings_without_consent(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    fake_ai.reply(GEMINI, chat(json.dumps(ANALYSIS)))
    me = await signup(client)
    uid = me["user"]["id"]
    await _connection(engine, uid, consent=False)
    await _reading(engine, uid, "manual", heart_rate=70, minutes_ago=120)
    google = await _reading(engine, uid, "google_health", heart_rate=99, minutes_ago=5)

    latest = await client.post(f"{API}/ai/biometrics-analysis", headers=bearer(me), json={})
    picked = await client.post(
        f"{API}/ai/biometrics-analysis", headers=bearer(me), json={"log_id": google}
    )

    assert latest.status_code == 200, latest.text
    assert latest.json()["historical_count"] == 1
    sent = fake_ai.calls[-1][1]["messages"][1]["content"]
    assert "70 bpm" in sent and "99" not in sent
    assert (picked.status_code, picked.json()["detail"]) == (403, READINGS_NOT_SHARED)
    assert len(fake_ai.calls) == 1


async def test_analysis_uses_google_readings_after_consent(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    fake_ai.reply(GEMINI, chat(json.dumps(ANALYSIS)))
    me = await signup(client)
    uid = me["user"]["id"]
    await _connection(engine, uid, consent=True)
    await _reading(engine, uid, "manual", heart_rate=70, minutes_ago=120)
    await _reading(engine, uid, "google_health", heart_rate=90, minutes_ago=5)

    response = await client.post(f"{API}/ai/biometrics-analysis", headers=bearer(me), json={})

    assert response.json()["historical_count"] == 2
    sent = fake_ai.calls[-1][1]["messages"][1]["content"]
    assert "- Heart rate: 90 bpm" in sent and "- Heart rate: 80 bpm" in sent


async def test_only_google_readings_and_no_consent_says_how_to_share(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    me = await signup(client)
    await _reading(engine, me["user"]["id"], "google_health", heart_rate=80)  # then disconnected

    response = await client.post(f"{API}/ai/biometrics-analysis", headers=bearer(me), json={})

    assert (response.status_code, response.json()["detail"]) == (403, READINGS_NOT_SHARED)
    assert fake_ai.calls == []


async def test_the_coachs_data_tool_follows_the_same_rule(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    refused, agreed = (await signup(client))["user"]["id"], (await signup(client))["user"]["id"]
    for uid, consent in ((refused, False), (agreed, True)):
        await _connection(engine, uid, consent=consent)
        await _reading(engine, uid, "manual", heart_rate=70)
        await _reading(engine, uid, "google_health", heart_rate=90)

    async with AsyncSession(engine) as db:
        sources = {}
        for uid in (refused, agreed):
            ctx = ToolContext(db=db, user_id=uuid.UUID(uid), profile=None, language="en")
            sources[uid] = sorted(r.source for r in await _biometrics(ctx, 7))

    assert sources[refused] == ["manual"]
    assert sources[agreed] == ["google_health", "manual"]


async def test_check_in_signals_ignore_google_readings_without_consent(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    refused, agreed = (await signup(client))["user"]["id"], (await signup(client))["user"]["id"]
    for uid, consent in ((refused, False), (agreed, True)):
        await _connection(engine, uid, consent=consent)
        await _reading(engine, uid, "google_health", stress=9)

    async with AsyncSession(engine) as db:
        signals = {}
        for uid in (refused, agreed):
            profile = await db.get(Profile, uuid.UUID(uid))
            found = await proactive.collect_signals(db, uuid.UUID(uid), profile)
            signals[uid] = {s.type for s in found}

    assert "high_stress" not in signals[refused]
    assert "high_stress" in signals[agreed]


async def _phone_link(engine: AsyncEngine, user_id: str, platform: str, *, consent: bool) -> None:
    await _sql(
        engine,
        "INSERT INTO phone_health_links (user_id, platform, ai_consent_at) "
        "VALUES (:user, :platform, :consent)",
        user=user_id,
        platform=platform,
        consent=datetime.now(UTC) if consent else None,
    )


async def _shared_sources(engine: AsyncEngine, user_id: str) -> set[str | None]:
    async with AsyncSession(engine) as db:
        uid = uuid.UUID(user_id)
        shared = await health_sharing.readings_for_ai(db, uid)
        rows = await db.scalars(
            select(BiometricLog.source).where(BiometricLog.user_id == uid, shared)
        )
        return set(rows)


async def test_phone_readings_need_their_own_consent(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    """Health Connect and HealthKit readings (#249) follow the same rule as
    Google's, each on its own link: agreeing for Google doesn't share them."""
    google_only, phone, own = [(await signup(client))["user"]["id"] for _ in range(3)]
    for uid in (google_only, phone, own):
        for source in ("manual", "google_health", "health_connect", "healthkit"):
            await _reading(engine, uid, source, heart_rate=70)
    await _connection(engine, google_only, consent=True)
    await _phone_link(engine, google_only, "health_connect", consent=False)
    await _phone_link(engine, phone, "health_connect", consent=True)
    await _phone_link(engine, own, "health_connect", consent=False)
    await _own_model(engine, own)

    assert await _shared_sources(engine, google_only) == {"manual", "google_health"}
    assert await _shared_sources(engine, phone) == {"manual", "health_connect"}
    assert await _shared_sources(engine, own) == {
        "manual",
        "google_health",
        "health_connect",
        "healthkit",
    }


async def test_analysis_leaves_out_phone_readings_without_consent(
    client: httpx.AsyncClient, engine: AsyncEngine, fake_ai: FakeAI
) -> None:
    me = await signup(client)
    uid = me["user"]["id"]
    await _phone_link(engine, uid, "health_connect", consent=False)
    phone = await _reading(engine, uid, "health_connect", heart_rate=99, minutes_ago=5)

    picked = await client.post(
        f"{API}/ai/biometrics-analysis", headers=bearer(me), json={"log_id": phone}
    )

    assert (picked.status_code, picked.json()["detail"]) == (403, READINGS_NOT_SHARED)
    assert fake_ai.calls == []

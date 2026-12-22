"""/wearables: the Google Health connection and sync (Part 8, #10; §8a).

Google is never called: a fake transport answers with the response shapes from
Google's REST reference (developers.google.com/health/reference/rest/v4).
"""

import json
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

import httpx
import jwt
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.api.routers.wearables import NEEDS_AI_CHOICE, NOT_CONNECTED
from app.core.config import settings
from app.services import google_health as gh
from tests.conftest import bearer, signup

API = "/api/v1"
REDIRECT = "http://localhost:8080/wearables"
ALL_SCOPES = list(gh.SCOPES)


def _error(code: int, status: str, reason: str) -> dict[str, Any]:
    """Google's error shape (the ACCOUNT_NOT_LINKED example in the docs)."""
    return {
        "error": {
            "code": code,
            "message": reason,
            "status": status,
            "details": [
                {
                    "@type": "type.googleapis.com/google.rpc.ErrorInfo",
                    "reason": reason,
                    "domain": "health.googleapis.com",
                }
            ],
        }
    }


def _date(day: datetime | Any) -> dict[str, int]:
    return {"year": day.year, "month": day.month, "day": day.day}


class FakeGoogle(httpx.AsyncBaseTransport):
    """OAuth and Google Health API endpoints, with knobs for each failure."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.granted = " ".join(ALL_SCOPES)
        self.linked = True
        self.refresh_ok = True
        self.rejected_tokens: set[str] = set()
        self.missing_scope: set[str] = set()
        self.busy = False
        self.revoked: list[str] = []
        self.issued = 0
        self.day = None  # the day data points are dated; set per test
        self.empty = False
        self.heart_rate = "58"

    # --- helpers for assertions
    def data_calls(self) -> list[httpx.Request]:
        return [r for r in self.requests if "/dataTypes/" in r.url.path]

    def token_calls(self, grant: str) -> list[dict[str, list[str]]]:
        forms = [
            parse_qs(r.content.decode())
            for r in self.requests
            if str(r.url).startswith(gh.TOKEN_URL)
        ]
        return [f for f in forms if f.get("grant_type") == [grant]]

    def _token(self) -> str:
        self.issued += 1
        return f"access-{self.issued}"

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        url = str(request.url)
        if url.startswith(gh.TOKEN_URL):
            return self._oauth(parse_qs(request.content.decode()))
        if url.startswith(gh.REVOKE_URL):
            self.revoked.append(parse_qs(request.content.decode())["token"][0])
            return httpx.Response(200)
        token = request.headers.get("Authorization", "").removeprefix("Bearer ")
        if token in self.rejected_tokens:
            return httpx.Response(401, json=_error(401, "UNAUTHENTICATED", "UNAUTHENTICATED"))
        if self.busy:
            return httpx.Response(429, json=_error(429, "RESOURCE_EXHAUSTED", "RATE_LIMITED"))
        path = request.url.path.removeprefix("/v4/users/me/")
        if path == "identity":
            if not self.linked:
                return httpx.Response(
                    400, json=_error(400, "FAILED_PRECONDITION", "ACCOUNT_NOT_LINKED")
                )
            return httpx.Response(
                200,
                json={"name": "users/me/identity", "healthUserId": "111111256096816351"},
            )
        data_type = path.split("/")[1]
        if data_type in self.missing_scope:
            return httpx.Response(403, json=_error(403, "PERMISSION_DENIED", "MISSING_OAUTH_SCOPE"))
        return httpx.Response(200, json={} if self.empty else self._data(data_type))

    def _oauth(self, form: dict[str, list[str]]) -> httpx.Response:
        if form["grant_type"] == ["authorization_code"]:
            if form["code"] != ["good-code"]:
                return httpx.Response(400, json={"error": "invalid_grant"})
            return httpx.Response(
                200,
                json={
                    "access_token": self._token(),
                    "expires_in": 3599,
                    "refresh_token": "refresh-1",
                    "scope": self.granted,
                    "token_type": "Bearer",
                },
            )
        if not self.refresh_ok:
            return httpx.Response(
                400, json={"error": "invalid_grant", "error_description": "Token revoked"}
            )
        return httpx.Response(
            200, json={"access_token": self._token(), "expires_in": 3599, "scope": self.granted}
        )

    def _data(self, data_type: str) -> dict[str, Any]:
        day = self.day
        if data_type == "daily-resting-heart-rate":
            return {
                "dataPoints": [
                    {
                        "name": "users/111/dataTypes/daily-resting-heart-rate/dataPoints/a",
                        "dailyRestingHeartRate": {
                            "date": _date(day),
                            "dailyRestingHeartRateMetadata": {"calculationMethod": "WITH_SLEEP"},
                            "beatsPerMinute": self.heart_rate,
                        },
                    }
                ]
            }
        if data_type == "daily-heart-rate-variability":
            return {
                "dataPoints": [
                    {
                        "dataSource": {"recordingMethod": "DERIVED", "platform": "FITBIT"},
                        "dailyHeartRateVariability": {
                            "date": _date(day),
                            "averageHeartRateVariabilityMilliseconds": 35.2,
                            "nonRemHeartRateBeatsPerMinute": "69",
                            "entropy": 2.541,
                            "deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds": 29.6,
                        },
                    }
                ]
            }
        if data_type == "daily-oxygen-saturation":
            # Newest first, as Google lists them; the older one must not win.
            return {
                "dataPoints": [
                    {
                        "dailyOxygenSaturation": {
                            "date": _date(day),
                            "averagePercentage": 97.43,
                            "lowerBoundPercentage": 94.0,
                            "upperBoundPercentage": 99.0,
                        }
                    },
                    {
                        "dailyOxygenSaturation": {
                            "date": _date(day - timedelta(days=1)),
                            "averagePercentage": 91.0,
                            "lowerBoundPercentage": 88.0,
                            "upperBoundPercentage": 93.0,
                        }
                    },
                ]
            }
        if data_type == "steps":
            return {
                "rollupDataPoints": [
                    {
                        "civilStartTime": {"date": _date(day)},
                        "civilEndTime": {"date": _date(day + timedelta(days=1))},
                        "steps": {"countSum": "8421"},
                    }
                ]
            }
        if data_type == "sleep":
            return {
                "dataPoints": [
                    {
                        "dataPointName": "users/111/dataTypes/sleep/dataPoints/night",
                        "sleep": {
                            "type": "STAGES",
                            "metadata": {"mainSleep": True, "nap": False},
                            "summary": {"minutesAsleep": "402", "minutesAwake": "41"},
                        },
                    },
                    {
                        "dataPointName": "users/111/dataTypes/sleep/dataPoints/nap",
                        "sleep": {
                            "type": "CLASSIC",
                            "metadata": {"mainSleep": False, "nap": True},
                            "summary": {"minutesAsleep": "30"},
                        },
                    },
                ]
            }
        raise AssertionError(f"unexpected data type {data_type}")


@pytest.fixture
def google(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeGoogle]:
    monkeypatch.setattr(settings, "google_health_client_id", "test-client")
    monkeypatch.setattr(settings, "google_health_client_secret", "test-secret")
    monkeypatch.setattr(settings, "google_health_redirect_uri", REDIRECT)
    monkeypatch.setattr(settings, "health_token_key", "a-long-random-test-key")
    fake = FakeGoogle()
    fake.day = datetime.now(UTC).date()
    gh.set_transport(fake)
    yield fake
    gh.set_transport(None)


async def _authorize(
    client: httpx.AsyncClient, session: dict, *, ai_consent: bool = True
) -> httpx.Response:
    return await client.post(
        f"{API}/wearables/google/authorize",
        headers=bearer(session),
        json={"ai_consent": ai_consent},
    )


async def _state(client: httpx.AsyncClient, session: dict, *, ai_consent: bool = True) -> str:
    response = await _authorize(client, session, ai_consent=ai_consent)
    assert response.status_code == 200, response.text
    return parse_qs(urlsplit(response.json()["url"]).query)["state"][0]


async def _connect(client: httpx.AsyncClient, session: dict, *, ai_consent: bool = True) -> dict:
    response = await client.post(
        f"{API}/wearables/google/callback",
        headers=bearer(session),
        json={"code": "good-code", "state": await _state(client, session, ai_consent=ai_consent)},
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _sync(client: httpx.AsyncClient, session: dict) -> httpx.Response:
    return await client.post(f"{API}/wearables/sync", headers=bearer(session))


async def _google_rows(engine: AsyncEngine, user_id: str) -> list[dict]:
    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT heart_rate, hrv, blood_oxygen, steps, sleep_hours FROM biometric_logs"
                " WHERE user_id = :u AND source = 'google_health'"
            ),
            {"u": user_id},
        )
        return [dict(row._mapping) for row in rows]


# --- access ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/wearables/connection"),
        ("DELETE", "/wearables/connection"),
        ("POST", "/wearables/google/authorize"),
        ("POST", "/wearables/google/callback"),
        ("POST", "/wearables/sync"),
        ("PUT", "/wearables/connection/ai-consent"),
    ],
)
async def test_needs_sign_in(client: httpx.AsyncClient, method: str, path: str) -> None:
    assert (await client.request(method, f"{API}{path}")).status_code == 401


async def test_unconfigured_server_says_so(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "google_health_client_id", "")
    session = await signup(client)

    connection = await client.get(f"{API}/wearables/connection", headers=bearer(session))
    authorize = await client.post(f"{API}/wearables/google/authorize", headers=bearer(session))
    sync = await _sync(client, session)

    assert connection.json() == {
        "available": False,
        "connected": False,
        "status": None,
        "granted_scopes": [],
        "readings": [],
        "connected_at": None,
        "last_synced_at": None,
        "ai_consent_at": None,
        "ai_uses_readings": False,
    }
    assert (authorize.status_code, authorize.json()["detail"]) == (503, gh.NOT_CONFIGURED)
    assert sync.status_code == 503


# --- consent --------------------------------------------------------------


async def test_consent_url_asks_for_read_only_health_data(
    client: httpx.AsyncClient, google: FakeGoogle
) -> None:
    session = await signup(client)

    response = await _authorize(client, session)

    url = urlsplit(response.json()["url"])
    query = {key: values[0] for key, values in parse_qs(url.query).items()}
    assert f"{url.scheme}://{url.netloc}{url.path}" == gh.AUTH_URL
    assert query["client_id"] == "test-client"
    assert query["redirect_uri"] == REDIRECT  # from settings, never from the browser
    assert query["scope"].split() == ALL_SCOPES
    assert all(scope.endswith(".readonly") for scope in ALL_SCOPES)
    assert (query["access_type"], query["prompt"], query["response_type"]) == (
        "offline",
        "consent",
        "code",
    )
    state = jwt.decode(query["state"], settings.jwt_secret, algorithms=["HS256"])
    assert state["sub"] == session["user"]["id"]
    assert state["type"] == gh.STATE_TYPE
    assert state["ai"] is True
    assert state["exp"] - state["iat"] == 600
    assert google.requests == []


def _forged_state(user_id: str, *, minutes: int = 10, secret: str | None = None) -> str:
    now = datetime.now(UTC)
    return jwt.encode(
        {
            "type": gh.STATE_TYPE,
            "sub": user_id,
            "iat": now - timedelta(minutes=20),
            "exp": now + timedelta(minutes=minutes),
        },
        secret or settings.jwt_secret,
        algorithm="HS256",
    )


async def test_a_bad_state_is_refused_before_google_is_asked(
    client: httpx.AsyncClient, google: FakeGoogle
) -> None:
    session = await signup(client)
    other = await signup(client)
    me = session["user"]["id"]
    good = await _state(client, session)
    states = {
        "tampered": good[:-4] + ("AAAA" if not good.endswith("AAAA") else "BBBB"),
        "expired": _forged_state(me, minutes=-1),
        "wrong key": _forged_state(me, secret="not-the-server-secret-but-long-enough"),
        "someone else's": await _state(client, other),
        "an access token": session["access_token"],
    }

    for name, state in states.items():
        response = await client.post(
            f"{API}/wearables/google/callback",
            headers=bearer(session),
            json={"code": "good-code", "state": state},
        )
        assert (response.status_code, response.json()["detail"]) == (400, gh.BAD_STATE), name
    assert google.token_calls("authorization_code") == []


async def test_connecting_stores_encrypted_tokens_and_the_granted_scopes(
    client: httpx.AsyncClient, engine: AsyncEngine, google: FakeGoogle
) -> None:
    session = await signup(client)

    body = await _connect(client, session)

    assert body["connected"] is True
    assert body["status"] == "active"
    assert body["granted_scopes"] == ALL_SCOPES
    assert body["readings"] == ["heart_rate", "hrv", "blood_oxygen", "steps", "sleep_hours"]
    [exchange] = google.token_calls("authorization_code")
    assert exchange["redirect_uri"] == [REDIRECT]
    assert exchange["client_secret"] == ["test-secret"]
    async with engine.connect() as conn:
        row = (
            await conn.execute(
                text(
                    "SELECT health_user_id, refresh_token_enc, access_token_enc, provider"
                    " FROM health_connections WHERE user_id = :u"
                ),
                {"u": session["user"]["id"]},
            )
        ).one()
    assert row.health_user_id == "111111256096816351"
    assert row.provider == "google_health"
    assert "refresh-1" not in row.refresh_token_enc
    assert gh.decrypt(row.refresh_token_enc) == "refresh-1"
    assert gh.decrypt(row.access_token_enc) == "access-1"


async def test_an_account_without_health_data_gets_a_clear_message(
    client: httpx.AsyncClient, engine: AsyncEngine, google: FakeGoogle
) -> None:
    google.linked = False
    session = await signup(client)

    response = await client.post(
        f"{API}/wearables/google/callback",
        headers=bearer(session),
        json={"code": "good-code", "state": await _state(client, session)},
    )

    assert (response.status_code, response.json()["detail"]) == (409, gh.NOT_LINKED)
    status = await client.get(f"{API}/wearables/connection", headers=bearer(session))
    assert status.json()["connected"] is False


@pytest.mark.parametrize(
    ("code", "granted", "detail"),
    [
        ("used-code", " ".join(ALL_SCOPES), "Google didn't accept that sign-in."),
        ("good-code", "openid email", gh.NO_SCOPES),
    ],
)
async def test_a_refused_code_or_no_health_scopes_does_not_connect(
    client: httpx.AsyncClient, google: FakeGoogle, code: str, granted: str, detail: str
) -> None:
    google.granted = granted
    session = await signup(client)

    response = await client.post(
        f"{API}/wearables/google/callback",
        headers=bearer(session),
        json={"code": code, "state": await _state(client, session)},
    )

    assert response.status_code == 400
    assert response.json()["detail"].startswith(detail)
    status = await client.get(f"{API}/wearables/connection", headers=bearer(session))
    assert status.json()["connected"] is False


# --- sync -----------------------------------------------------------------


async def test_sync_writes_one_row_for_the_day_and_updates_it(
    client: httpx.AsyncClient, engine: AsyncEngine, google: FakeGoogle
) -> None:
    session = await signup(client)
    await _connect(client, session)

    first = await _sync(client, session)

    assert first.status_code == 200, first.text
    body = first.json()
    assert body["day"] == google.day.isoformat()
    assert body["skipped"] == []
    reading = body["reading"]
    assert reading["source"] == "google_health"
    assert (reading["heart_rate"], reading["hrv"], reading["steps"]) == (58, 35, 8421)
    assert reading["blood_oxygen"] == 97.43  # the newest daily value, not the night before
    assert reading["sleep_hours"] == 7.2  # 402 + 30 minutes asleep
    assert len(google.data_calls()) == 5

    google.heart_rate = "61"
    second = (await _sync(client, session)).json()

    assert second["reading"]["id"] == reading["id"]
    assert await _google_rows(engine, session["user"]["id"]) == [
        {
            "heart_rate": 61,
            "hrv": 35,
            "blood_oxygen": Decimal("97.43"),
            "steps": 8421,
            "sleep_hours": Decimal("7.20"),
        }
    ]
    status = (await client.get(f"{API}/wearables/connection", headers=bearer(session))).json()
    assert status["last_synced_at"] is not None


async def test_sync_asks_google_for_the_users_local_day(
    client: httpx.AsyncClient, google: FakeGoogle
) -> None:
    session = await signup(client)
    zone = "Pacific/Kiritimati"  # UTC+14: often a day ahead of UTC
    await client.patch(
        f"{API}/profiles/me",
        headers=bearer(session),
        json={"notification_preferences": {"timezone": zone}},
    )
    day = datetime.now(ZoneInfo(zone)).date()
    google.day = day
    await _connect(client, session)

    body = (await _sync(client, session)).json()

    assert body["day"] == day.isoformat()
    calls = {r.url.path.split("/")[5]: r for r in google.data_calls()}
    nxt = (day + timedelta(days=1)).isoformat()
    assert calls["daily-resting-heart-rate"].url.params["filter"] == (
        f'daily_resting_heart_rate.date >= "{day}" AND daily_resting_heart_rate.date < "{nxt}"'
    )
    # Daily SpO2 is dated by the UTC day the night ended: one day back too.
    prev = (day - timedelta(days=1)).isoformat()
    assert calls["daily-oxygen-saturation"].url.params["filter"] == (
        f'daily_oxygen_saturation.date >= "{prev}" AND daily_oxygen_saturation.date < "{nxt}"'
    )
    assert calls["sleep"].url.path.endswith("/sleep/dataPoints:reconcile")
    assert calls["sleep"].url.params["filter"] == (
        f'sleep.interval.civil_end_time >= "{day}" AND sleep.interval.civil_end_time < "{nxt}"'
    )
    rollup = calls["steps"]
    assert (rollup.method, rollup.url.path.split("/")[-1]) == ("POST", "dataPoints:dailyRollUp")
    sent = json.loads(rollup.content)
    assert sent["windowSizeDays"] == 1
    assert sent["range"]["start"]["date"] == _date(day)
    assert sent["range"]["end"]["date"] == _date(day + timedelta(days=1))


async def test_partial_scopes_only_read_what_was_allowed(
    client: httpx.AsyncClient, google: FakeGoogle
) -> None:
    google.granted = gh.SCOPE_SLEEP
    session = await signup(client)

    connected = await _connect(client, session)
    body = (await _sync(client, session)).json()

    assert connected["readings"] == ["sleep_hours"]
    assert [r.url.path.split("/")[5] for r in google.data_calls()] == ["sleep"]
    assert body["skipped"] == ["heart_rate", "hrv", "blood_oxygen", "steps"]
    assert body["reading"]["sleep_hours"] == 7.2
    assert body["reading"]["heart_rate"] is None


async def test_a_scope_google_says_is_missing_is_skipped(
    client: httpx.AsyncClient, google: FakeGoogle
) -> None:
    session = await signup(client)
    await _connect(client, session)
    google.missing_scope = {"sleep"}

    body = (await _sync(client, session)).json()

    assert body["skipped"] == ["sleep_hours"]
    assert body["reading"]["sleep_hours"] is None
    assert body["reading"]["steps"] == 8421


async def test_a_day_with_no_data_writes_nothing(
    client: httpx.AsyncClient, engine: AsyncEngine, google: FakeGoogle
) -> None:
    session = await signup(client)
    await _connect(client, session)
    google.empty = True

    response = await _sync(client, session)

    assert response.status_code == 200
    assert response.json()["reading"] is None
    assert await _google_rows(engine, session["user"]["id"]) == []


async def test_an_expired_access_token_is_refreshed_first(
    client: httpx.AsyncClient, engine: AsyncEngine, google: FakeGoogle
) -> None:
    session = await signup(client)
    await _connect(client, session)
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "UPDATE health_connections SET access_token_expires_at = now() - interval '1 hour'"
                " WHERE user_id = :u"
            ),
            {"u": session["user"]["id"]},
        )

    response = await _sync(client, session)

    assert response.status_code == 200
    [refresh] = google.token_calls("refresh_token")
    assert refresh["refresh_token"] == ["refresh-1"]
    tokens = {r.headers["Authorization"] for r in google.data_calls()}
    assert tokens == {"Bearer access-2"}


async def test_a_rejected_access_token_is_refreshed_and_tried_once_more(
    client: httpx.AsyncClient, google: FakeGoogle
) -> None:
    session = await signup(client)
    await _connect(client, session)
    google.rejected_tokens = {"access-1"}

    response = await _sync(client, session)

    assert response.status_code == 200, response.text
    assert len(google.token_calls("refresh_token")) == 1
    assert response.json()["reading"]["steps"] == 8421


async def test_a_revoked_refresh_token_asks_the_user_to_reconnect(
    client: httpx.AsyncClient, google: FakeGoogle
) -> None:
    session = await signup(client)
    await _connect(client, session)
    google.rejected_tokens = {"access-1"}
    google.refresh_ok = False

    response = await _sync(client, session)

    assert (response.status_code, response.json()["detail"]) == (409, gh.RECONNECT)
    status = (await client.get(f"{API}/wearables/connection", headers=bearer(session))).json()
    assert status["status"] == "needs_reconnect"
    calls = len(google.requests)
    again = await _sync(client, session)
    assert again.status_code == 409
    assert len(google.requests) == calls  # Google isn't asked again

    google.refresh_ok = True
    reconnected = await _connect(client, session)
    assert reconnected["status"] == "active"


async def test_google_being_busy_is_a_503_with_retry_advice(
    client: httpx.AsyncClient, engine: AsyncEngine, google: FakeGoogle
) -> None:
    session = await signup(client)
    await _connect(client, session)
    google.busy = True

    response = await _sync(client, session)

    assert (response.status_code, response.json()["detail"]) == (503, gh.BUSY)
    assert await _google_rows(engine, session["user"]["id"]) == []


async def test_sync_without_a_connection(client: httpx.AsyncClient, google: FakeGoogle) -> None:
    session = await signup(client)

    response = await _sync(client, session)

    assert response.status_code == 404
    assert google.requests == []


# --- AI consent (#106) ------------------------------------------------------


async def _own_model(engine: AsyncEngine, user_id: str) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO user_ai_models (user_id, base_url, api_key_encrypted, key_hint,"
                " chat_model, checked_at)"
                " VALUES (:u, 'https://example.com/v1', 'x', '', 'm', now())"
            ),
            {"u": user_id},
        )


async def _consent(client: httpx.AsyncClient, session: dict, consent: bool) -> httpx.Response:
    return await client.put(
        f"{API}/wearables/connection/ai-consent", headers=bearer(session), json={"consent": consent}
    )


async def test_connecting_needs_consent_or_an_own_model(
    client: httpx.AsyncClient, google: FakeGoogle
) -> None:
    session = await signup(client)

    no_body = await client.post(f"{API}/wearables/google/authorize", headers=bearer(session))
    refused = await _authorize(client, session, ai_consent=False)

    for response in (no_body, refused):
        assert (response.status_code, response.json()["detail"]) == (400, NEEDS_AI_CHOICE)
    assert google.requests == []


async def test_consent_given_before_google_is_saved_on_the_connection(
    client: httpx.AsyncClient, google: FakeGoogle
) -> None:
    session = await signup(client)

    body = await _connect(client, session)

    assert body["ai_consent_at"] is not None
    assert body["ai_uses_readings"] is True


async def test_an_own_model_connects_without_consent(
    client: httpx.AsyncClient, engine: AsyncEngine, google: FakeGoogle
) -> None:
    session = await signup(client)
    await _own_model(engine, session["user"]["id"])

    body = await _connect(client, session, ai_consent=False)

    assert body["connected"] is True
    assert body["ai_consent_at"] is None
    assert body["ai_uses_readings"] is True  # through the user's own model


async def test_a_reconnect_without_consent_clears_the_earlier_one(
    client: httpx.AsyncClient, engine: AsyncEngine, google: FakeGoogle
) -> None:
    session = await signup(client)
    await _connect(client, session)
    await _own_model(engine, session["user"]["id"])

    body = await _connect(client, session, ai_consent=False)

    assert body["ai_consent_at"] is None


async def test_consent_can_be_withdrawn_and_given_again(
    client: httpx.AsyncClient, google: FakeGoogle
) -> None:
    session = await signup(client)
    first = (await _connect(client, session))["ai_consent_at"]

    kept = await _consent(client, session, True)
    stopped = await _consent(client, session, False)
    status = (await client.get(f"{API}/wearables/connection", headers=bearer(session))).json()
    again = await _consent(client, session, True)

    assert kept.json()["ai_consent_at"] == first  # agreeing twice keeps the first time
    assert (stopped.json()["ai_consent_at"], stopped.json()["ai_uses_readings"]) == (None, False)
    assert status["ai_uses_readings"] is False
    assert again.json()["ai_consent_at"] is not None
    assert again.json()["ai_uses_readings"] is True


async def test_consent_without_a_connection_or_for_someone_else(
    client: httpx.AsyncClient, google: FakeGoogle
) -> None:
    alice, bob = await signup(client), await signup(client)
    await _connect(client, alice)

    bob_stop = await _consent(client, bob, False)
    bad = await client.put(
        f"{API}/wearables/connection/ai-consent", headers=bearer(bob), json={"consent": "maybe"}
    )

    assert (bob_stop.status_code, bob_stop.json()["detail"]) == (404, NOT_CONNECTED)
    assert bad.status_code == 422
    alice_status = await client.get(f"{API}/wearables/connection", headers=bearer(alice))
    assert alice_status.json()["ai_consent_at"] is not None


# --- disconnect -------------------------------------------------------------


async def test_disconnecting_revokes_at_google_and_keeps_the_readings(
    client: httpx.AsyncClient, engine: AsyncEngine, google: FakeGoogle
) -> None:
    session = await signup(client)
    await _connect(client, session)
    await _sync(client, session)

    response = await client.delete(f"{API}/wearables/connection", headers=bearer(session))

    assert response.status_code == 204
    assert google.revoked == ["refresh-1"]
    status = (await client.get(f"{API}/wearables/connection", headers=bearer(session))).json()
    assert status["connected"] is False
    assert len(await _google_rows(engine, session["user"]["id"])) == 1
    again = await client.delete(f"{API}/wearables/connection", headers=bearer(session))
    assert again.status_code == 204
    assert google.revoked == ["refresh-1"]


# --- ownership ------------------------------------------------------------


async def test_one_user_cannot_see_use_or_remove_anothers_connection(
    client: httpx.AsyncClient, engine: AsyncEngine, google: FakeGoogle
) -> None:
    alice = await signup(client)
    bob = await signup(client)
    await _connect(client, alice)
    await _sync(client, alice)

    bob_status = await client.get(f"{API}/wearables/connection", headers=bearer(bob))
    bob_sync = await _sync(client, bob)
    bob_delete = await client.delete(f"{API}/wearables/connection", headers=bearer(bob))
    bob_logs = await client.get(f"{API}/biometric-logs", headers=bearer(bob))

    assert bob_status.json()["connected"] is False
    assert bob_sync.status_code == 404
    assert bob_delete.status_code == 204
    assert bob_logs.json() == []
    alice_status = await client.get(f"{API}/wearables/connection", headers=bearer(alice))
    assert alice_status.json()["connected"] is True
    assert google.revoked == []
    assert len(await _google_rows(engine, alice["user"]["id"])) == 1


# --- small pieces ---------------------------------------------------------


@pytest.mark.parametrize(
    ("body", "reason"),
    [
        (_error(400, "FAILED_PRECONDITION", "ACCOUNT_NOT_LINKED"), "ACCOUNT_NOT_LINKED"),
        ({"error": {"code": 403, "status": "PERMISSION_DENIED"}}, "PERMISSION_DENIED"),
        ({"error": "invalid_grant"}, ""),
        ("not json", ""),
    ],
)
def test_error_reason(body: Any, reason: str) -> None:
    response = (
        httpx.Response(400, json=body) if isinstance(body, dict) else httpx.Response(400, text=body)
    )
    assert gh.error_reason(response) == reason


def test_tokens_from_another_key_need_a_reconnect(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "health_token_key", "first-key")
    stored = gh.encrypt("refresh-1")
    monkeypatch.setattr(settings, "health_token_key", "second-key")
    with pytest.raises(gh.NeedsReconnect):
        gh.decrypt(stored)


def test_state_is_tied_to_one_user() -> None:
    me, someone = uuid.uuid4(), uuid.uuid4()
    state = gh.make_state(me)
    gh.check_state(state, me)
    with pytest.raises(gh.HealthError):
        gh.check_state(state, someone)


def test_state_carries_the_ai_choice() -> None:
    me = uuid.uuid4()
    assert gh.check_state(gh.make_state(me, ai_consent=True), me) is True
    assert gh.check_state(gh.make_state(me), me) is False
    assert gh.check_state(_forged_state(str(me)), me) is False  # no claim means no

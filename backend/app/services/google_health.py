"""Wearables through the Google Health API (Part 8, #10; MIGRATION_PLAN.md §8a).

Google's successor to the Fitbit Web API: Google OAuth 2.0 for consent, then
`https://health.googleapis.com/v4` for the data. Field names and paths follow
Google's REST reference (developers.google.com/health/reference/rest/v4):

- daily records (resting heart rate, HRV, SpO2) are listed with a filter on
  their `date`; only `>=` and `<` are allowed, so one day is `>= D AND < D+1`
- steps come from `dataPoints:dailyRollUp` as `steps.countSum`
- sleep comes from `dataPoints:reconcile`, filtered on the session's civil
  end time, as `sleep.summary.minutesAsleep`
- int64 values (`beatsPerMinute`, `countSum`, minutes) arrive as strings

Tokens are stored Fernet-encrypted with HEALTH_TOKEN_KEY. Every HTTP call goes
through `_transport` so tests never reach Google.
"""

import asyncio
import base64
import hashlib
import logging
import secrets
import uuid
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta, tzinfo
from decimal import Decimal
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt
from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings

logger = logging.getLogger(__name__)

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
API = "https://health.googleapis.com/v4/users/me"

SCOPE_METRICS = (
    "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly"
)
SCOPE_ACTIVITY = "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly"
SCOPE_SLEEP = "https://www.googleapis.com/auth/googlehealth.sleep.readonly"
SCOPES = (SCOPE_METRICS, SCOPE_ACTIVITY, SCOPE_SLEEP)

# What each reading needs. A scope the user unticked skips its readings.
READING_SCOPES = {
    "heart_rate": SCOPE_METRICS,
    "hrv": SCOPE_METRICS,
    "blood_oxygen": SCOPE_METRICS,
    "steps": SCOPE_ACTIVITY,
    "sleep_hours": SCOPE_SLEEP,
}

STATE_TYPE = "google_health_state"
STATE_LIFETIME = timedelta(minutes=10)
TIMEOUT_SECONDS = 15.0
# Refresh a little early so a token doesn't expire between check and use.
EXPIRY_MARGIN = timedelta(minutes=2)

NOT_CONFIGURED = "Wearable connections aren't set up on this server yet."
BUSY = "Google Health is busy right now. Try again in a minute."
UNREACHABLE = "Couldn't reach Google Health. Try again in a minute."
RECONNECT = "Google Health needs you to connect again."
BAD_STATE = "That connection link has expired or isn't yours. Start again from Wearables."
NOT_LINKED = (
    "This Google account has no Fitbit or Google Health data yet. Set up your "
    "device in the Fitbit app with this Google account, then connect again."
)
NO_SCOPES = "Allow at least one kind of health data on Google's screen to connect."


class HealthError(Exception):
    """A failure with a message the app can show and the HTTP status for it."""

    def __init__(self, detail: str, status_code: int) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


class NeedsReconnect(HealthError):
    """Google refused the refresh token: the user has to consent again."""

    def __init__(self) -> None:
        super().__init__(RECONNECT, 409)


class TokenRejected(Exception):
    """A data call answered 401: the access token is no good."""


# --- process state, and a seam for tests ----------------------------------

_transport: httpx.AsyncBaseTransport | None = None


def set_transport(transport: httpx.AsyncBaseTransport | None) -> None:
    """Tests route every Google call through a fake transport."""
    global _transport
    _transport = transport


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=TIMEOUT_SECONDS, transport=_transport)


def configured() -> bool:
    return all(
        (
            settings.google_health_client_id,
            settings.google_health_client_secret,
            settings.google_health_redirect_uri,
            settings.health_token_key,
        )
    )


def require_configured() -> None:
    if not configured():
        raise HealthError(NOT_CONFIGURED, 503)


# --- stored tokens ----------------------------------------------------------


def _fernet() -> Fernet:
    if not settings.health_token_key:
        raise HealthError(NOT_CONFIGURED, 503)
    # Any long random string works as the key: it's hashed into a Fernet key.
    digest = hashlib.sha256(settings.health_token_key.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt(token: str) -> str:
    return _fernet().encrypt(token.encode()).decode()


def decrypt(token: str) -> str:
    """A token encrypted under another key can't be used: connect again."""
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as exc:
        raise NeedsReconnect from exc


# --- consent ----------------------------------------------------------------


def make_state(user_id: uuid.UUID, now: datetime | None = None, *, ai_consent: bool = False) -> str:
    """Signed, short-lived, and tied to the user who started the connection.
    It carries the AI choice the user made before leaving for Google (#106)."""
    now = now or datetime.now(UTC)
    payload = {
        "type": STATE_TYPE,
        "sub": str(user_id),
        "nonce": secrets.token_urlsafe(16),
        "ai": ai_consent,
        "iat": now,
        "exp": now + STATE_LIFETIME,
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def check_state(state: str, user_id: uuid.UUID) -> bool:
    """Raises on a bad state; returns whether the user agreed to AI use."""
    try:
        payload = jwt.decode(
            state, settings.jwt_secret, algorithms=["HS256"], options={"require": ["exp", "sub"]}
        )
    except jwt.PyJWTError as exc:
        raise HealthError(BAD_STATE, 400) from exc
    if payload.get("type") != STATE_TYPE or payload.get("sub") != str(user_id):
        raise HealthError(BAD_STATE, 400)
    return payload.get("ai") is True


def consent_url(user_id: uuid.UUID, *, ai_consent: bool = False) -> str:
    require_configured()
    query = {
        "client_id": settings.google_health_client_id,
        "redirect_uri": settings.google_health_redirect_uri,
        "response_type": "code",
        "scope": " ".join(SCOPES),
        "access_type": "offline",
        # Always ask, so Google sends a refresh token on every connection.
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": make_state(user_id, ai_consent=ai_consent),
    }
    return f"{AUTH_URL}?{urlencode(query)}"


# --- Google responses -------------------------------------------------------


def _json(response: httpx.Response) -> dict[str, Any]:
    try:
        body = response.json()
    except ValueError:
        return {}
    return body if isinstance(body, dict) else {}


def error_reason(response: httpx.Response) -> str:
    """The `reason` from a Google API error's ErrorInfo detail, else its
    `status` (e.g. "FAILED_PRECONDITION"), else ""."""
    error = _json(response).get("error")
    if not isinstance(error, dict):
        return ""
    for detail in error.get("details") or []:
        if isinstance(detail, dict) and detail.get("reason"):
            return str(detail["reason"])
    return str(error.get("status") or "")


def _raise_for_busy(response: httpx.Response) -> None:
    if response.status_code in (429, 500, 502, 503, 504):
        logger.warning("Google Health answered %s", response.status_code)
        raise HealthError(BUSY, 503)


@dataclass
class Tokens:
    access_token: str
    expires_at: datetime
    refresh_token: str | None
    scopes: list[str]


def _tokens(body: dict[str, Any], now: datetime) -> Tokens:
    granted = str(body.get("scope") or "").split()
    return Tokens(
        access_token=str(body["access_token"]),
        expires_at=now + timedelta(seconds=int(body.get("expires_in") or 3600)),
        refresh_token=body.get("refresh_token"),
        scopes=[scope for scope in SCOPES if scope in granted],
    )


async def _post_token(form: dict[str, str]) -> httpx.Response:
    try:
        async with _client() as client:
            return await client.post(TOKEN_URL, data=form)
    except httpx.HTTPError as exc:
        logger.warning("Google token call failed: %s", type(exc).__name__)
        raise HealthError(UNREACHABLE, 503) from exc


async def exchange_code(code: str, now: datetime | None = None) -> Tokens:
    """The one-time code from Google's redirect, swapped for tokens. Uses the
    fixed redirect URI from settings, never one from the browser."""
    require_configured()
    now = now or datetime.now(UTC)
    response = await _post_token(
        {
            "code": code,
            "client_id": settings.google_health_client_id,
            "client_secret": settings.google_health_client_secret,
            "redirect_uri": settings.google_health_redirect_uri,
            "grant_type": "authorization_code",
        }
    )
    _raise_for_busy(response)
    if response.status_code != 200:
        # invalid_grant here: the code was used already or has expired.
        raise HealthError("Google didn't accept that sign-in. Try connecting again.", 400)
    tokens = _tokens(_json(response), now)
    if not tokens.refresh_token:
        raise HealthError("Google didn't send a lasting sign-in. Try connecting again.", 400)
    if not tokens.scopes:
        raise HealthError(NO_SCOPES, 400)
    return tokens


async def refresh(refresh_token: str, now: datetime | None = None) -> Tokens:
    require_configured()
    now = now or datetime.now(UTC)
    response = await _post_token(
        {
            "client_id": settings.google_health_client_id,
            "client_secret": settings.google_health_client_secret,
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        }
    )
    _raise_for_busy(response)
    if response.status_code != 200:
        # invalid_grant: revoked, expired, or the password changed.
        raise NeedsReconnect
    return _tokens(_json(response), now)


async def revoke(token: str) -> None:
    """Best effort: the connection is removed here even if Google can't be reached."""
    try:
        async with _client() as client:
            response = await client.post(REVOKE_URL, data={"token": token})
        if response.status_code != 200:
            logger.info("Google revoke answered %s", response.status_code)
    except httpx.HTTPError as exc:
        logger.info("Google revoke failed: %s", type(exc).__name__)


async def _api(client: httpx.AsyncClient, method: str, path: str, access_token: str, **kw: Any):
    try:
        response = await client.request(
            method, f"{API}/{path}", headers={"Authorization": f"Bearer {access_token}"}, **kw
        )
    except httpx.HTTPError as exc:
        logger.warning("Google Health call failed: %s", type(exc).__name__)
        raise HealthError(UNREACHABLE, 503) from exc
    if response.status_code == 401:
        raise TokenRejected
    _raise_for_busy(response)
    return response


async def health_user_id(access_token: str) -> str:
    """Google's id for the user's health data; also proves the account is linked."""
    async with _client() as client:
        response = await _api(client, "GET", "identity", access_token)
    if error_reason(response) == "ACCOUNT_NOT_LINKED":
        raise HealthError(NOT_LINKED, 409)
    if response.status_code != 200:
        raise HealthError(UNREACHABLE, 503)
    return str(_json(response).get("healthUserId") or "")


# --- one day's readings -----------------------------------------------------


@dataclass
class DayReading:
    heart_rate: int | None = None
    hrv: int | None = None
    blood_oxygen: Decimal | None = None
    steps: int | None = None
    sleep_hours: Decimal | None = None
    # Readings left out: no scope granted, or Google said the scope is missing.
    skipped: list[str] = field(default_factory=list)

    def values(self) -> dict[str, Any]:
        names = ("heart_rate", "hrv", "blood_oxygen", "steps", "sleep_hours")
        return {name: getattr(self, name) for name in names if getattr(self, name) is not None}


class _MissingScope(Exception):
    pass


def _day_filter(name: str, day: date, end: date | None = None) -> str:
    end = end or day + timedelta(days=1)
    return f'{name} >= "{day.isoformat()}" AND {name} < "{end.isoformat()}"'


def _civil(day: date) -> dict[str, Any]:
    return {
        "date": {"year": day.year, "month": day.month, "day": day.day},
        "time": {"hours": 0, "minutes": 0, "seconds": 0, "nanos": 0},
    }


def _checked(response: httpx.Response) -> dict[str, Any]:
    if response.status_code == 403 and error_reason(response) == "MISSING_OAUTH_SCOPE":
        raise _MissingScope
    if response.status_code != 200:
        logger.warning("Google Health data call answered %s", response.status_code)
        raise HealthError(UNREACHABLE, 503)
    return _json(response)


def _date_of(value: Any) -> tuple[int, int, int]:
    d = value.get("date") if isinstance(value, dict) else None
    if not isinstance(d, dict):
        return (0, 0, 0)
    return (int(d.get("year") or 0), int(d.get("month") or 0), int(d.get("day") or 0))


def _latest_daily(body: dict[str, Any], key: str) -> dict[str, Any] | None:
    values = [p.get(key) for p in body.get("dataPoints") or [] if isinstance(p, dict)]
    values = [v for v in values if isinstance(v, dict)]
    return max(values, key=_date_of) if values else None


async def _daily(
    client: httpx.AsyncClient, token: str, data_type: str, key: str, day: date, start: date
) -> dict[str, Any] | None:
    name = data_type.replace("-", "_") + ".date"
    params = {"filter": _day_filter(name, start, day + timedelta(days=1))}
    response = await _api(client, "GET", f"dataTypes/{data_type}/dataPoints", token, params=params)
    return _latest_daily(_checked(response), key)


async def _resting_heart_rate(client: httpx.AsyncClient, token: str, day: date) -> int | None:
    value = await _daily(
        client, token, "daily-resting-heart-rate", "dailyRestingHeartRate", day, day
    )
    bpm = value.get("beatsPerMinute") if value else None
    return int(bpm) if bpm not in (None, "") else None


async def _hrv(client: httpx.AsyncClient, token: str, day: date) -> int | None:
    value = await _daily(
        client, token, "daily-heart-rate-variability", "dailyHeartRateVariability", day, day
    )
    ms = value.get("averageHeartRateVariabilityMilliseconds") if value else None
    return round(float(ms)) if ms not in (None, "") else None


async def _blood_oxygen(client: httpx.AsyncClient, token: str, day: date) -> Decimal | None:
    # Google dates daily SpO2 by the UTC date the night ended, which can be the
    # day before the user's local date: look one day back, take the newest.
    value = await _daily(
        client,
        token,
        "daily-oxygen-saturation",
        "dailyOxygenSaturation",
        day,
        day - timedelta(days=1),
    )
    pct = value.get("averagePercentage") if value else None
    return Decimal(str(round(float(pct), 2))) if pct not in (None, "") else None


async def _steps(client: httpx.AsyncClient, token: str, day: date) -> int | None:
    body = {
        "range": {"start": _civil(day), "end": _civil(day + timedelta(days=1))},
        "windowSizeDays": 1,
    }
    response = await _api(
        client, "POST", "dataTypes/steps/dataPoints:dailyRollUp", token, json=body
    )
    for point in _checked(response).get("rollupDataPoints") or []:
        total = (point.get("steps") or {}).get("countSum") if isinstance(point, dict) else None
        if total not in (None, ""):
            return int(total)
    return None  # not worn that day


async def _sleep_hours(client: httpx.AsyncClient, token: str, day: date) -> Decimal | None:
    params = {"filter": _day_filter("sleep.interval.civil_end_time", day), "pageSize": 25}
    response = await _api(
        client, "GET", "dataTypes/sleep/dataPoints:reconcile", token, params=params
    )
    minutes = 0
    found = False
    for point in _checked(response).get("dataPoints") or []:
        summary = (
            ((point.get("sleep") or {}).get("summary") or {}) if isinstance(point, dict) else {}
        )
        asleep = summary.get("minutesAsleep")
        if asleep not in (None, ""):
            minutes += int(asleep)
            found = True
    return Decimal(str(round(minutes / 60, 2))) if found else None


FETCHERS = {
    "heart_rate": _resting_heart_rate,
    "hrv": _hrv,
    "blood_oxygen": _blood_oxygen,
    "steps": _steps,
    "sleep_hours": _sleep_hours,
}


async def fetch_day(access_token: str, scopes: list[str], day: date) -> DayReading:
    """The readings for one local day, fetched in parallel (at most 5 calls,
    well inside Google's 300 a minute per user). Raises TokenRejected on 401."""
    reading = DayReading()
    wanted = [name for name in FETCHERS if READING_SCOPES[name] in scopes]
    reading.skipped = [name for name in FETCHERS if name not in wanted]

    async with _client() as client:

        async def one(name: str) -> tuple[str, Any]:
            try:
                return name, await FETCHERS[name](client, access_token, day)
            except _MissingScope:
                return name, _MissingScope

        # Let every call finish before the client closes, then raise: a 401
        # first, so the caller refreshes the token and tries once more.
        results = await asyncio.gather(*(one(name) for name in wanted), return_exceptions=True)

    failures = [r for r in results if isinstance(r, BaseException)]
    for failure in sorted(failures, key=lambda f: not isinstance(f, TokenRejected)):
        raise failure

    for name, value in results:  # type: ignore[misc]
        if value is _MissingScope:
            reading.skipped.append(name)
        else:
            setattr(reading, name, value)
    return reading


def local_day(zone: tzinfo, now: datetime | None = None) -> date:
    return (now or datetime.now(UTC)).astimezone(zone).date()


def day_bounds(day: date, zone: tzinfo) -> tuple[datetime, datetime]:
    start = datetime(day.year, day.month, day.day, tzinfo=zone)
    end = start + timedelta(days=1)
    return start, end

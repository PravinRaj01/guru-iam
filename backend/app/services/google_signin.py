"""Checks the ID token Google's sign-in button gives the page (#168).

The button (Google Identity Services) hands the page a JWT signed by Google.
It's trusted only after checking the signature against Google's published
keys, that it was issued for our client ID, by Google, hasn't expired, and
that Google has verified the email. No client secret and no redirect.
"""

import math
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx
import jwt

from app.core.config import settings

CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs"
ISSUERS = ("accounts.google.com", "https://accounts.google.com")
# Google rotates its keys every few days and says how long to cache them;
# an hour is well inside that, and a token signed with a newer key refetches.
_CACHE_SECONDS = 3600
# An unknown key id refetches at most this often, so made-up ids can't make
# every request call Google.
_REFETCH_SECONDS = 60
# Google stamps `iat` as the popup closes and we check it straight away, so a
# server clock a second behind Google's would refuse a fresh token as "not yet
# valid" (#221). A minute either way is common practice and still refuses old
# or made-up timestamps; `exp` gets the same allowance.
_CLOCK_LEEWAY_SECONDS = 60

_keys: dict[str, Any] = {}
# None until the first fetch. Not 0.0: time.monotonic() counts from when the
# machine booted, so on a fresh server it is small, and an age measured from
# 0.0 looked too young to fetch, refusing every token for a minute (#232).
_fetched_at: float | None = None


class InvalidGoogleToken(Exception):
    """Anything wrong with the token. The message is for logs, not callers."""


@dataclass(frozen=True)
class GoogleIdentity:
    sub: str
    email: str
    # The first name only (#204): enough to greet the member, less than the
    # full name for a recovery app. None when Google sends neither name.
    first_name: str | None = None
    # When Google issued the token: adding a password asks for a recent one (#260).
    issued_at: datetime | None = None


async def _fetch_keys() -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(CERTS_URL)
        response.raise_for_status()
    return {key["kid"]: key for key in response.json()["keys"]}


async def _key_for(kid: str) -> Any:
    global _keys, _fetched_at
    age = math.inf if _fetched_at is None else time.monotonic() - _fetched_at
    if age > _CACHE_SECONDS or (kid not in _keys and age > _REFETCH_SECONDS):
        try:
            _keys = await _fetch_keys()
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            raise InvalidGoogleToken(f"couldn't fetch Google's keys: {exc}") from exc
        _fetched_at = time.monotonic()
    if kid not in _keys:
        raise InvalidGoogleToken("unknown signing key")
    return jwt.PyJWK(_keys[kid]).key


async def verify(token: str) -> GoogleIdentity:
    """The Google account behind a sign-in button's ID token, or
    InvalidGoogleToken."""
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise InvalidGoogleToken(f"not a JWT: {exc}") from exc
    if header.get("alg") != "RS256" or not header.get("kid"):
        raise InvalidGoogleToken("unexpected header")

    key = await _key_for(header["kid"])
    try:
        claims = jwt.decode(
            token,
            key,
            algorithms=["RS256"],
            audience=settings.google_signin_client_id,
            issuer=ISSUERS,
            leeway=_CLOCK_LEEWAY_SECONDS,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
    except jwt.PyJWTError as exc:
        raise InvalidGoogleToken(str(exc)) from exc

    email = claims.get("email")
    if not email or claims.get("email_verified") is not True:
        raise InvalidGoogleToken("email missing or not verified by Google")
    return GoogleIdentity(
        sub=str(claims["sub"]),
        email=str(email),
        first_name=_first_name(claims),
        issued_at=datetime.fromtimestamp(int(claims["iat"]), UTC),
    )


def _first_name(claims: dict[str, Any]) -> str | None:
    name = str(claims.get("given_name") or "").strip()
    if not name:
        # Only the full name: its first word.
        parts = str(claims.get("name") or "").split()
        name = parts[0] if parts else ""
    return name[:100] or None

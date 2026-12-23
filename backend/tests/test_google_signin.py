"""Sign in with Google (#168). Google is never called: the tests sign their
own ID tokens and stand in for Google's published keys."""

import json
import time
import uuid
from collections.abc import Iterator

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import settings
from app.services import google_signin
from tests.conftest import signup, unique_email

AUTH = "/api/v1/auth"
CLIENT_ID = "test-client.apps.googleusercontent.com"
KID = "test-key"

_google_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture(autouse=True)
def google(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(settings, "google_signin_client_id", CLIENT_ID)
    public = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(_google_key.public_key()))

    async def fake_keys() -> dict:
        return {KID: {**public, "kid": KID, "alg": "RS256", "use": "sig"}}

    monkeypatch.setattr(google_signin, "_fetch_keys", fake_keys)
    monkeypatch.setattr(google_signin, "_keys", {})
    monkeypatch.setattr(google_signin, "_fetched_at", 0.0)
    yield


def id_token(*, key=_google_key, **claims) -> str:
    now = int(time.time())
    body = {
        "iss": "https://accounts.google.com",
        "aud": CLIENT_ID,
        "sub": uuid.uuid4().hex,
        "email": unique_email(),
        "email_verified": True,
        "iat": now,
        "exp": now + 600,
    } | claims
    return jwt.encode(body, key, algorithm="RS256", headers={"kid": KID})


async def _google(client: httpx.AsyncClient, token: str) -> httpx.Response:
    return await client.post(f"{AUTH}/google", json={"credential": token})


async def _user(engine: AsyncEngine, email: str):
    async with engine.connect() as conn:
        return (
            await conn.execute(
                text("SELECT id, password_hash, email_confirmed_at FROM users WHERE email = :e"),
                {"e": email},
            )
        ).one()


async def test_a_new_email_gets_a_confirmed_account_without_a_password(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    email = unique_email()
    sub = uuid.uuid4().hex
    response = await _google(client, id_token(sub=sub, email=email, name="Real Name"))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["user"]["email"] == email
    assert body["user"]["has_password"] is False

    user = await _user(engine, email)
    assert user.password_hash is None
    assert user.email_confirmed_at is not None
    async with engine.connect() as conn:
        pseudonym = await conn.scalar(
            text("SELECT pseudonym FROM profiles WHERE id = :id"), {"id": user.id}
        )
    assert pseudonym == "Anonymous"  # never the Google name

    again = await _google(client, id_token(sub=sub, email=email))
    assert again.json()["user"]["id"] == body["user"]["id"]


@pytest.mark.parametrize(
    ("claims", "key"),
    [
        ({}, _other_key),  # not signed by Google
        ({"aud": "someone-elses-client"}, _google_key),
        ({"iss": "https://evil.example.com"}, _google_key),
        ({"exp": int(time.time()) - 60}, _google_key),
        ({"email_verified": False}, _google_key),
    ],
    ids=["bad-signature", "wrong-audience", "wrong-issuer", "expired", "unverified-email"],
)
async def test_a_bad_token_is_refused(client: httpx.AsyncClient, claims: dict, key) -> None:
    response = await _google(client, id_token(key=key, **claims))
    assert response.status_code == 401


async def test_garbage_is_refused(client: httpx.AsyncClient) -> None:
    assert (await _google(client, "not-a-token")).status_code == 401


async def test_it_answers_503_until_set_up(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "google_signin_client_id", "")
    assert (await _google(client, id_token())).status_code == 503


async def test_a_confirmed_password_account_is_linked_and_keeps_its_password(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    email = unique_email()
    session = await signup(client, email, "right-password")
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE users SET email_confirmed_at = now() WHERE email = :e"), {"e": email}
        )

    response = await _google(client, id_token(email=email))
    assert response.status_code == 200
    assert response.json()["user"]["id"] == session["user"]["id"]
    assert response.json()["user"]["has_password"] is True
    login = await client.post(f"{AUTH}/login", json={"email": email, "password": "right-password"})
    assert login.status_code == 200
    refreshed = await client.post(
        f"{AUTH}/refresh", json={"refresh_token": session["refresh_token"]}
    )
    assert refreshed.status_code == 200


async def test_an_unconfirmed_account_loses_its_password_and_sessions(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    """Someone registered the address without owning it; Google proves the
    real owner, so the squatter's password and sessions stop working."""
    email = unique_email()
    squatter = await signup(client, email, "squatter-password")

    response = await _google(client, id_token(email=email))
    assert response.status_code == 200
    assert response.json()["user"]["has_password"] is False

    user = await _user(engine, email)
    assert user.password_hash is None
    assert user.email_confirmed_at is not None
    login = await client.post(
        f"{AUTH}/login", json={"email": email, "password": "squatter-password"}
    )
    assert login.status_code == 401
    refreshed = await client.post(
        f"{AUTH}/refresh", json={"refresh_token": squatter["refresh_token"]}
    )
    assert refreshed.status_code == 401


async def test_a_google_account_linked_to_a_never_signs_in_as_b(
    client: httpx.AsyncClient,
) -> None:
    a_email = unique_email()
    sub_a = uuid.uuid4().hex
    a = (await _google(client, id_token(sub=sub_a, email=a_email))).json()
    b = await signup(client)

    # A's Google account now claiming B's email still signs in as A.
    as_a = await _google(client, id_token(sub=sub_a, email=b["user"]["email"]))
    assert as_a.json()["user"]["id"] == a["user"]["id"]

    # A different Google account with A's email can't take A over.
    other = await _google(client, id_token(sub=uuid.uuid4().hex, email=a_email))
    assert other.status_code == 409


async def test_password_login_is_refused_for_a_google_only_account(
    client: httpx.AsyncClient,
) -> None:
    email = unique_email()
    await _google(client, id_token(email=email))
    login = await client.post(f"{AUTH}/login", json={"email": email, "password": "anything-at-all"})
    assert login.status_code == 401


async def test_too_many_bad_tokens_are_refused(client: httpx.AsyncClient) -> None:
    for _ in range(settings.login_max_failures_per_email):
        assert (await _google(client, "not-a-token")).status_code == 401
    assert (await _google(client, id_token())).status_code == 429


async def test_made_up_key_ids_dont_refetch_googles_keys_every_time(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = 0
    real = google_signin._fetch_keys

    async def counting() -> dict:
        nonlocal calls
        calls += 1
        return await real()

    monkeypatch.setattr(google_signin, "_fetch_keys", counting)
    assert (await _google(client, id_token())).status_code == 200
    forged = jwt.encode({"sub": "x"}, _other_key, algorithm="RS256", headers={"kid": "made-up"})
    for _ in range(3):
        assert (await _google(client, forged)).status_code == 401
    assert calls == 1

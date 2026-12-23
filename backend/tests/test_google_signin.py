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
    monkeypatch.setattr(google_signin, "_fetched_at", None)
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
    response = await _google(
        client, id_token(sub=sub, email=email, name="Kavi Raman", given_name="Kavi")
    )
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
    assert pseudonym == "Kavi"  # the first name only, never the full name (#204)

    again = await _google(client, id_token(sub=sub, email=email))
    assert again.json()["user"]["id"] == body["user"]["id"]


@pytest.mark.parametrize(
    ("claims", "key"),
    [
        ({}, _other_key),  # not signed by Google
        ({"aud": "someone-elses-client"}, _google_key),
        ({"iss": "https://evil.example.com"}, _google_key),
        ({"exp": int(time.time()) - 600}, _google_key),
        ({"iat": int(time.time()) + 600}, _google_key),
        ({"email_verified": False}, _google_key),
    ],
    ids=[
        "bad-signature",
        "wrong-audience",
        "wrong-issuer",
        "expired",
        "issued-in-the-future",
        "unverified-email",
    ],
)
async def test_a_bad_token_is_refused(client: httpx.AsyncClient, claims: dict, key) -> None:
    response = await _google(client, id_token(key=key, **claims))
    assert response.status_code == 401


async def test_a_server_clock_a_little_behind_googles_still_signs_in(
    client: httpx.AsyncClient,
) -> None:
    # Google stamped the token a few seconds "after" our clock's now (#221).
    response = await _google(client, id_token(iat=int(time.time()) + 5))
    assert response.status_code == 200, response.text


async def test_a_refused_token_logs_why_but_not_the_token(
    client: httpx.AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    token = id_token(aud="someone-elses-client")
    with caplog.at_level("WARNING", logger="app.api.routers.auth"):
        assert (await _google(client, token)).status_code == 401
    assert "Google sign-in refused" in caplog.text
    assert "audience" in caplog.text.lower()
    assert token not in caplog.text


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


async def test_a_freshly_booted_server_fetches_googles_keys(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    # time.monotonic() counts from boot: a few seconds on a new server (#232).
    monkeypatch.setattr(google_signin.time, "monotonic", lambda: 5.0)
    assert (await _google(client, id_token())).status_code == 200


# --- display name from Google (#204) ------------------------------------------------


async def _pseudonym(engine: AsyncEngine, user_id: str) -> str | None:
    async with engine.connect() as conn:
        return await conn.scalar(
            text("SELECT pseudonym FROM profiles WHERE id = :id"), {"id": user_id}
        )


@pytest.mark.parametrize(
    ("claims", "expected"),
    [
        ({"name": "Kavi Raman"}, "Kavi"),  # no given_name: the first word
        ({"given_name": "  "}, "Anonymous"),
        ({}, "Anonymous"),
    ],
)
async def test_the_display_name_falls_back_sensibly(
    client: httpx.AsyncClient, engine: AsyncEngine, claims: dict, expected: str
) -> None:
    response = await _google(client, id_token(**claims))
    assert await _pseudonym(engine, response.json()["user"]["id"]) == expected


async def test_an_anonymous_google_account_picks_up_the_first_name(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    """Accounts Google created before #204 were all called Anonymous."""
    sub, email = uuid.uuid4().hex, unique_email()
    first = await _google(client, id_token(sub=sub, email=email))
    user_id = first.json()["user"]["id"]
    assert await _pseudonym(engine, user_id) == "Anonymous"

    await _google(client, id_token(sub=sub, email=email, given_name="Kavi"))
    assert await _pseudonym(engine, user_id) == "Kavi"


async def test_a_chosen_name_is_never_replaced(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    sub, email = uuid.uuid4().hex, unique_email()
    first = await _google(client, id_token(sub=sub, email=email, given_name="Kavi"))
    user_id = first.json()["user"]["id"]
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE profiles SET pseudonym = 'Quiet River' WHERE id = :id"), {"id": user_id}
        )
    await _google(client, id_token(sub=sub, email=email, given_name="Kavi"))
    assert await _pseudonym(engine, user_id) == "Quiet River"


async def test_a_form_account_keeps_its_name_when_google_is_linked(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    """Someone who signed up with the form and left the name blank chose Anonymous."""
    email = unique_email()
    session = await signup(client, email)
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE users SET email_confirmed_at = now() WHERE email = :e"), {"e": email}
        )
    sub = uuid.uuid4().hex
    for _ in range(2):  # linking, then a later sign-in
        await _google(client, id_token(sub=sub, email=email, given_name="Kavi"))
    assert await _pseudonym(engine, session["user"]["id"]) == "Anonymous"

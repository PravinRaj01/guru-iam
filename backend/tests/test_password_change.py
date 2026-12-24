"""Changing a password, or adding one to an account made with Google (#260).
Google is never called: the tokens are signed with the test key from
test_google_signin."""

import time
import uuid
from email.message import EmailMessage

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import settings
from app.services import mailer
from tests.conftest import bearer, signup, unique_email
from tests.test_google_signin import _other_key, google, id_token  # noqa: F401

AUTH = "/api/v1/auth"


@pytest.fixture
def outbox(monkeypatch: pytest.MonkeyPatch) -> list[EmailMessage]:
    sent: list[EmailMessage] = []
    monkeypatch.setattr(settings, "smtp_host", "smtp.example.com")
    monkeypatch.setattr(settings, "smtp_from", "Guru <hello@example.com>")
    monkeypatch.setattr(settings, "app_url", "https://guru.example")
    monkeypatch.setattr(mailer, "_deliver", sent.append)
    return sent


async def _change(client: httpx.AsyncClient, session: dict, **body) -> httpx.Response:
    return await client.post(f"{AUTH}/password", json=body, headers=bearer(session))


async def _login(client: httpx.AsyncClient, email: str, password: str) -> httpx.Response:
    return await client.post(f"{AUTH}/login", json={"email": email, "password": password})


async def _refresh(client: httpx.AsyncClient, session: dict) -> httpx.Response:
    return await client.post(f"{AUTH}/refresh", json={"refresh_token": session["refresh_token"]})


async def _google_member(client: httpx.AsyncClient) -> tuple[dict, str, str]:
    """A member who signed up with Google and has no password."""
    email, sub = unique_email(), uuid.uuid4().hex
    response = await client.post(
        f"{AUTH}/google", json={"credential": id_token(sub=sub, email=email)}
    )
    assert response.status_code == 200, response.text
    assert response.json()["user"]["has_password"] is False
    return response.json(), email, sub


async def test_needs_a_session(client: httpx.AsyncClient) -> None:
    response = await client.post(
        f"{AUTH}/password", json={"new_password": "a-new-password", "current_password": "x"}
    )
    assert response.status_code == 401


async def test_changes_the_password_with_the_current_one(client: httpx.AsyncClient) -> None:
    email = unique_email()
    session = await signup(client, email)
    other_device = (await _login(client, email, "correct-horse")).json()

    response = await _change(
        client, session, current_password="correct-horse", new_password="battery-staple"
    )
    assert response.status_code == 200, response.text
    fresh = response.json()
    assert fresh["user"]["has_password"] is True

    assert (await _login(client, email, "correct-horse")).status_code == 401
    assert (await _login(client, email, "battery-staple")).status_code == 200
    # Every earlier session ends; the one handed back works.
    assert (await _refresh(client, other_device)).status_code == 401
    assert (await _refresh(client, session)).status_code == 401
    assert (await _refresh(client, fresh)).status_code == 200


async def test_a_wrong_current_password_is_a_400_not_a_401(client: httpx.AsyncClient) -> None:
    email = unique_email()
    session = await signup(client, email)

    response = await _change(
        client, session, current_password="nope", new_password="battery-staple"
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Your current password is wrong."
    missing = await _change(client, session, new_password="battery-staple")
    assert missing.status_code == 400
    # Nothing changed, and the session still works.
    assert (await _login(client, email, "correct-horse")).status_code == 200
    assert (await _refresh(client, session)).status_code == 200


async def test_rejects_a_short_new_password(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    response = await _change(
        client, session, current_password="correct-horse", new_password="short"
    )
    assert response.status_code == 422


async def test_wrong_guesses_are_throttled(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "login_max_failures_per_email", 3)
    session = await signup(client)
    for _ in range(3):
        response = await _change(client, session, current_password="nope", new_password="x" * 8)
        assert response.status_code == 400
    response = await _change(
        client, session, current_password="correct-horse", new_password="battery-staple"
    )
    assert response.status_code == 429


async def test_a_google_member_adds_a_password_after_confirming_with_google(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    session, email, sub = await _google_member(client)

    response = await _change(
        client,
        session,
        new_password="battery-staple",
        google_credential=id_token(sub=sub, email=email),
    )
    assert response.status_code == 200, response.text
    assert response.json()["user"]["has_password"] is True
    assert (await _login(client, email, "battery-staple")).status_code == 200
    assert (await _refresh(client, session)).status_code == 401
    # Google sign-in keeps working alongside the password.
    again = await client.post(f"{AUTH}/google", json={"credential": id_token(sub=sub, email=email)})
    assert again.status_code == 200
    async with engine.connect() as conn:
        links = await conn.scalar(
            text("SELECT count(*) FROM google_accounts WHERE sub = :s"), {"s": sub}
        )
    assert links == 1


async def test_a_google_member_must_confirm_with_google(client: httpx.AsyncClient) -> None:
    session, email, _ = await _google_member(client)

    missing = await _change(client, session, new_password="battery-staple")
    assert missing.status_code == 400
    # A current password is no use to an account that has none.
    guessed = await _change(
        client, session, new_password="battery-staple", current_password="anything"
    )
    assert guessed.status_code == 400
    assert (await _login(client, email, "battery-staple")).status_code == 401


async def test_refuses_a_different_google_account(client: httpx.AsyncClient) -> None:
    session, email, _ = await _google_member(client)
    response = await _change(
        client,
        session,
        new_password="battery-staple",
        google_credential=id_token(sub=uuid.uuid4().hex, email=unique_email()),
    )
    assert response.status_code == 400
    assert (await _login(client, email, "battery-staple")).status_code == 401


async def test_refuses_an_old_or_forged_google_token(client: httpx.AsyncClient) -> None:
    session, email, sub = await _google_member(client)
    now = int(time.time())
    stale = id_token(sub=sub, email=email, iat=now - 20 * 60, exp=now + 30 * 60)
    forged = id_token(sub=sub, email=email, key=_other_key)

    for credential in (stale, forged):
        response = await _change(
            client, session, new_password="battery-staple", google_credential=credential
        )
        assert response.status_code == 400, response.text
    assert (await _login(client, email, "battery-staple")).status_code == 401


async def test_emails_the_member_about_the_change(
    client: httpx.AsyncClient, outbox: list[EmailMessage]
) -> None:
    email = unique_email()
    session = await signup(client, email)
    outbox.clear()  # the sign-up confirmation

    response = await _change(
        client, session, current_password="correct-horse", new_password="battery-staple"
    )
    assert response.status_code == 200
    assert len(outbox) == 1
    assert outbox[0]["To"] == email
    assert outbox[0]["Subject"] == "Your Guru password was changed"
    assert "https://guru.example/auth" in outbox[0].get_content()


async def test_emails_a_google_member_that_a_password_was_added(
    client: httpx.AsyncClient, outbox: list[EmailMessage]
) -> None:
    session, email, sub = await _google_member(client)
    outbox.clear()

    response = await _change(
        client,
        session,
        new_password="battery-staple",
        google_credential=id_token(sub=sub, email=email),
    )
    assert response.status_code == 200
    assert [m["Subject"] for m in outbox] == ["A password was added to your Guru account"]

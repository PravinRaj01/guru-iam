"""Email confirmation and password reset (#145). No mail server is
contacted: `mailer._deliver` is replaced and the messages collected."""

import re
from email.message import EmailMessage

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import settings
from app.services import account_email, mailer
from tests.conftest import bearer, signup, unique_email

AUTH = "/api/v1/auth"


@pytest.fixture
def outbox(monkeypatch: pytest.MonkeyPatch) -> list[EmailMessage]:
    sent: list[EmailMessage] = []
    monkeypatch.setattr(settings, "smtp_host", "smtp.example.com")
    monkeypatch.setattr(settings, "smtp_from", "Guru <hello@example.com>")
    monkeypatch.setattr(settings, "app_url", "https://guru.example")
    monkeypatch.setattr(mailer, "_deliver", sent.append)
    return sent


def _token(message: EmailMessage, page: str) -> str:
    match = re.search(rf"https://guru\.example{page}\?token=([\w-]+)", message.get_content())
    assert match, message.get_content()
    return match.group(1)


async def _me(client: httpx.AsyncClient, session: dict) -> dict:
    return (await client.get(f"{AUTH}/me", headers=bearer(session))).json()


async def test_sign_up_sends_a_confirmation_link_in_the_chosen_language(
    client: httpx.AsyncClient, outbox: list[EmailMessage]
) -> None:
    email = unique_email()
    response = await client.post(
        f"{AUTH}/signup", json={"email": email, "password": "a-long-password", "language": "ms"}
    )
    assert response.status_code == 201
    assert response.json()["user"]["needs_email_confirmation"] is True
    [message] = outbox
    assert message["To"] == email
    assert message["Subject"] == "Sahkan e-mel anda untuk Guru"
    _token(message, "/confirm-email")


async def test_a_confirmation_link_works_once(
    client: httpx.AsyncClient, outbox: list[EmailMessage]
) -> None:
    session = await signup(client)
    token = _token(outbox[0], "/confirm-email")

    assert (await client.post(f"{AUTH}/email/confirm", json={"token": token})).status_code == 204
    assert (await _me(client, session))["needs_email_confirmation"] is False
    again = await client.post(f"{AUTH}/email/confirm", json={"token": token})
    assert again.status_code == 400


async def test_an_expired_link_is_refused(
    client: httpx.AsyncClient, engine: AsyncEngine, outbox: list[EmailMessage]
) -> None:
    await signup(client)
    token = _token(outbox[0], "/confirm-email")
    async with engine.begin() as conn:
        await conn.execute(text("UPDATE email_tokens SET expires_at = now() - interval '1 minute'"))
    response = await client.post(f"{AUTH}/email/confirm", json={"token": token})
    assert response.status_code == 400


async def test_a_link_stops_working_if_the_address_changed(
    client: httpx.AsyncClient, engine: AsyncEngine, outbox: list[EmailMessage]
) -> None:
    """A link proves only the address it was sent to, never another one."""
    session = await signup(client)
    token = _token(outbox[0], "/confirm-email")
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE users SET email = :new WHERE id = :id"),
            {"new": unique_email(), "id": session["user"]["id"]},
        )
    response = await client.post(f"{AUTH}/email/confirm", json={"token": token})
    assert response.status_code == 400


async def test_a_reset_link_cant_confirm_and_a_confirm_link_cant_reset(
    client: httpx.AsyncClient, outbox: list[EmailMessage]
) -> None:
    session = await signup(client)
    confirm = _token(outbox[0], "/confirm-email")
    await client.post(f"{AUTH}/password/forgot", json={"email": session["user"]["email"]})
    reset = _token(outbox[1], "/reset-password")

    wrong_kind = await client.post(
        f"{AUTH}/password/reset", json={"token": confirm, "password": "another-password"}
    )
    assert wrong_kind.status_code == 400
    assert (await client.post(f"{AUTH}/email/confirm", json={"token": reset})).status_code == 400


async def test_resending_is_limited(client: httpx.AsyncClient, outbox: list[EmailMessage]) -> None:
    session = await signup(client)  # the first link
    for _ in range(account_email.RESEND_LIMIT - 1):
        response = await client.post(f"{AUTH}/email/resend", headers=bearer(session))
        assert response.status_code == 202
    assert len(outbox) == account_email.RESEND_LIMIT
    limited = await client.post(f"{AUTH}/email/resend", headers=bearer(session))
    assert limited.status_code == 429


async def test_a_confirmed_member_gets_no_new_link(
    client: httpx.AsyncClient, engine: AsyncEngine, outbox: list[EmailMessage]
) -> None:
    session = await signup(client)
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE users SET email_confirmed_at = now() WHERE id = :id"),
            {"id": session["user"]["id"]},
        )
    assert (await client.post(f"{AUTH}/email/resend", headers=bearer(session))).status_code == 202
    assert len(outbox) == 1  # only the sign-up link
    assert (await _me(client, session))["needs_email_confirmation"] is False


async def test_the_community_waits_for_confirmation(
    client: httpx.AsyncClient, outbox: list[EmailMessage]
) -> None:
    session = await signup(client)
    post = {"message": "Day three and holding on."}
    refused = await client.post("/api/v1/community/posts", json=post, headers=bearer(session))
    assert refused.status_code == 403

    token = _token(outbox[0], "/confirm-email")
    await client.post(f"{AUTH}/email/confirm", json={"token": token})
    allowed = await client.post("/api/v1/community/posts", json=post, headers=bearer(session))
    assert allowed.status_code == 201


async def test_nobody_is_held_back_while_email_isnt_set_up(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    assert session["user"]["needs_email_confirmation"] is False
    post = {"message": "Day three and holding on."}
    response = await client.post("/api/v1/community/posts", json=post, headers=bearer(session))
    assert response.status_code == 201
    forgot = await client.post(f"{AUTH}/password/forgot", json={"email": unique_email()})
    assert forgot.status_code == 503


async def test_forgot_password_answers_the_same_for_unknown_emails(
    client: httpx.AsyncClient, outbox: list[EmailMessage]
) -> None:
    response = await client.post(f"{AUTH}/password/forgot", json={"email": unique_email()})
    assert response.status_code == 202
    assert outbox == []


async def test_a_reset_sets_the_password_and_ends_other_sessions(
    client: httpx.AsyncClient, outbox: list[EmailMessage]
) -> None:
    email = unique_email()
    old = await signup(client, email, "old-password-1")
    assert (await client.post(f"{AUTH}/password/forgot", json={"email": email})).status_code == 202
    token = _token(outbox[-1], "/reset-password")

    reset = await client.post(
        f"{AUTH}/password/reset", json={"token": token, "password": "new-password-2"}
    )
    assert reset.status_code == 200
    assert reset.json()["user"]["needs_email_confirmation"] is False  # the link proved it

    stale = await client.post(f"{AUTH}/refresh", json={"refresh_token": old["refresh_token"]})
    assert stale.status_code == 401
    old_login = await client.post(
        f"{AUTH}/login", json={"email": email, "password": "old-password-1"}
    )
    assert old_login.status_code == 401
    new_login = await client.post(
        f"{AUTH}/login", json={"email": email, "password": "new-password-2"}
    )
    assert new_login.status_code == 200
    reused = await client.post(
        f"{AUTH}/password/reset", json={"token": token, "password": "third-password-3"}
    )
    assert reused.status_code == 400


async def test_using_one_reset_link_ends_the_others(
    client: httpx.AsyncClient, outbox: list[EmailMessage]
) -> None:
    email = unique_email()
    await signup(client, email)
    for _ in range(2):
        await client.post(f"{AUTH}/password/forgot", json={"email": email})
    first, second = (_token(m, "/reset-password") for m in outbox[-2:])
    ok = await client.post(
        f"{AUTH}/password/reset", json={"token": second, "password": "new-password-2"}
    )
    assert ok.status_code == 200
    late = await client.post(
        f"{AUTH}/password/reset", json={"token": first, "password": "new-password-3"}
    )
    assert late.status_code == 400


async def test_forgot_password_is_rate_limited(
    client: httpx.AsyncClient, outbox: list[EmailMessage]
) -> None:
    email = unique_email()
    for _ in range(settings.login_max_failures_per_email):
        await client.post(f"{AUTH}/password/forgot", json={"email": email})
    limited = await client.post(f"{AUTH}/password/forgot", json={"email": email})
    assert limited.status_code == 429


async def test_a_mail_server_failure_doesnt_fail_sign_up(
    client: httpx.AsyncClient, outbox: list[EmailMessage], monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(message: EmailMessage) -> None:
        raise OSError("connection refused")

    monkeypatch.setattr(mailer, "_deliver", broken)
    response = await client.post(
        f"{AUTH}/signup", json={"email": unique_email(), "password": "a-long-password"}
    )
    assert response.status_code == 201


class _FakeSMTP:
    """Stands in for smtplib.SMTP / SMTP_SSL and records what was called."""

    calls: list[str] = []

    def __init__(self, host: str, port: int, **kwargs: object) -> None:
        _FakeSMTP.calls.append(f"{type(self).__name__}:{host}:{port}")

    def __enter__(self) -> "_FakeSMTP":
        return self

    def __exit__(self, *exc: object) -> None:
        _FakeSMTP.calls.append("quit")

    def starttls(self, **kwargs: object) -> None:
        _FakeSMTP.calls.append("starttls")

    def login(self, username: str, password: str) -> None:
        _FakeSMTP.calls.append("login")

    def send_message(self, message: EmailMessage) -> None:
        _FakeSMTP.calls.append("send")


class _FakeSMTPSSL(_FakeSMTP):
    pass


@pytest.mark.parametrize(
    ("security", "username", "expected"),
    [
        ("starttls", "me", ["_FakeSMTP:smtp.example.com:587", "starttls", "login", "send", "quit"]),
        ("ssl", "me", ["_FakeSMTPSSL:smtp.example.com:587", "login", "send", "quit"]),
        ("none", "", ["_FakeSMTP:smtp.example.com:587", "send", "quit"]),
    ],
)
async def test_the_connection_follows_smtp_security(
    monkeypatch: pytest.MonkeyPatch, security: str, username: str, expected: list[str]
) -> None:
    monkeypatch.setattr(settings, "smtp_host", "smtp.example.com")
    monkeypatch.setattr(settings, "smtp_from", "hello@example.com")
    monkeypatch.setattr(settings, "smtp_security", security)
    monkeypatch.setattr(settings, "smtp_username", username)
    monkeypatch.setattr(mailer.smtplib, "SMTP", _FakeSMTP)
    monkeypatch.setattr(mailer.smtplib, "SMTP_SSL", _FakeSMTPSSL)
    _FakeSMTP.calls = []
    assert await mailer.send("member@example.com", "Hello", "Body") is True
    assert _FakeSMTP.calls == expected

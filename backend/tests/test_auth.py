"""Auth routes (MIGRATION_PLAN.md §4, issue #4)."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated

import bcrypt
import httpx
import jwt
from fastapi import Depends, FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.api.deps import require_admin, require_moderator
from app.core.config import settings
from app.models.users import User
from tests.conftest import bearer, signup, unique_email

AUTH = "/api/v1/auth"


async def _login(client: httpx.AsyncClient, email: str, password: str) -> httpx.Response:
    return await client.post(f"{AUTH}/login", json={"email": email, "password": password})


async def _password_hash(engine: AsyncEngine, email: str) -> str:
    async with engine.connect() as conn:
        return await conn.scalar(
            text("SELECT password_hash FROM users WHERE email = :e"), {"e": email}
        )


# --- signup ---------------------------------------------------------------


async def test_signup_returns_a_session_and_creates_the_profile(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    email = unique_email()
    response = await client.post(
        f"{AUTH}/signup", json={"email": email, "password": "secret-one", "pseudonym": " Sam "}
    )
    assert response.status_code == 201
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == settings.access_token_minutes * 60
    assert body["user"]["email"] == email
    assert body["user"]["roles"] == []

    async with engine.connect() as conn:
        profile = (
            await conn.execute(
                text("SELECT pseudonym, sobriety_start_date FROM profiles WHERE id = :id"),
                {"id": body["user"]["id"]},
            )
        ).one()
    assert profile.pseudonym == "Sam"
    assert profile.sobriety_start_date is not None
    assert (await _password_hash(engine, email)).startswith("$argon2id$")


async def test_signup_without_a_pseudonym_is_anonymous(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    session = await signup(client)
    async with engine.connect() as conn:
        pseudonym = await conn.scalar(
            text("SELECT pseudonym FROM profiles WHERE id = :id"), {"id": session["user"]["id"]}
        )
    assert pseudonym == "Anonymous"


async def test_signup_twice_with_the_same_email_in_any_case_is_409(
    client: httpx.AsyncClient,
) -> None:
    email = unique_email()
    await signup(client, email)
    response = await client.post(
        f"{AUTH}/signup", json={"email": email.upper(), "password": "another-one"}
    )
    assert response.status_code == 409
    assert "already registered" in response.json()["detail"]


async def test_signup_rejects_a_short_password_and_a_bad_email(client: httpx.AsyncClient) -> None:
    short = await client.post(
        f"{AUTH}/signup", json={"email": unique_email(), "password": "1234567"}
    )
    bad_email = await client.post(f"{AUTH}/signup", json={"email": "nope", "password": "12345678"})
    assert short.status_code == 422
    assert bad_email.status_code == 422


# --- login ----------------------------------------------------------------


async def test_login_works_and_records_the_sign_in(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    email = unique_email()
    await signup(client, email, "right-password")
    response = await _login(client, email.upper(), "right-password")
    assert response.status_code == 200
    async with engine.connect() as conn:
        last = await conn.scalar(
            text("SELECT last_sign_in_at FROM users WHERE email = :e"), {"e": email}
        )
    assert last is not None


async def test_wrong_password_and_unknown_email_get_the_same_401(
    client: httpx.AsyncClient,
) -> None:
    email = unique_email()
    await signup(client, email, "right-password")
    wrong_password = await _login(client, email, "wrong-password")
    unknown_email = await _login(client, unique_email(), "right-password")
    assert wrong_password.status_code == unknown_email.status_code == 401
    assert wrong_password.json() == unknown_email.json() == {"detail": "Invalid email or password"}


async def test_a_migrated_bcrypt_password_works_and_is_rehashed(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    """Supabase stored `$2a$10$` bcrypt hashes; users keep their passwords."""
    email = unique_email()
    supabase_hash = bcrypt.hashpw(b"old-password", bcrypt.gensalt(10, prefix=b"2a")).decode()
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO users (id, email, password_hash) VALUES (:id, :e, :h)"),
            {"id": uuid.uuid4(), "e": email, "h": supabase_hash},
        )

    first = await _login(client, email, "old-password")
    assert first.status_code == 200
    assert (await _password_hash(engine, email)).startswith("$argon2id$")
    second = await _login(client, email, "old-password")
    assert second.status_code == 200


async def test_an_inactive_user_cannot_log_in(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    email = unique_email()
    await signup(client, email, "right-password")
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE users SET is_active = false WHERE email = :e"), {"e": email}
        )
    response = await _login(client, email, "right-password")
    assert response.status_code == 401


async def test_too_many_failures_lock_the_email_even_for_the_right_password(
    client: httpx.AsyncClient,
) -> None:
    email = unique_email()
    await signup(client, email, "right-password")
    for _ in range(settings.login_max_failures_per_email):
        assert (await _login(client, email, "wrong")).status_code == 401
    locked = await _login(client, email, "right-password")
    assert locked.status_code == 429


async def test_too_many_attempts_from_one_ip_are_refused(client: httpx.AsyncClient) -> None:
    for _ in range(settings.login_max_attempts_per_ip):
        await _login(client, unique_email(), "whatever")
    response = await _login(client, unique_email(), "whatever")
    assert response.status_code == 429


# --- access tokens --------------------------------------------------------


async def test_me_returns_the_user_and_roles(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    session = await signup(client)
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO user_roles (user_id, role) VALUES (:id, 'moderator')"),
            {"id": session["user"]["id"]},
        )
    response = await client.get(f"{AUTH}/me", headers=bearer(session))
    assert response.status_code == 200
    assert response.json()["roles"] == ["moderator"]


async def test_me_without_a_valid_token_is_401(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    expired = jwt.encode(
        {
            "sub": session["user"]["id"],
            "type": "access",
            "exp": datetime.now(UTC) - timedelta(seconds=1),
        },
        settings.jwt_secret,
        algorithm="HS256",
    )
    forged = jwt.encode(
        {
            "sub": session["user"]["id"],
            "type": "access",
            "exp": datetime.now(UTC) + timedelta(hours=1),
        },
        "a-different-signing-key-of-at-least-32-bytes",
        algorithm="HS256",
    )
    for headers in (
        {},
        {"Authorization": "Bearer garbage"},
        {"Authorization": f"Bearer {expired}"},
        {"Authorization": f"Bearer {forged}"},
        # A refresh token is not an access token.
        {"Authorization": f"Bearer {session['refresh_token']}"},
    ):
        assert (await client.get(f"{AUTH}/me", headers=headers)).status_code == 401


# --- refresh and logout ---------------------------------------------------


async def _refresh(client: httpx.AsyncClient, refresh_token: str) -> httpx.Response:
    return await client.post(f"{AUTH}/refresh", json={"refresh_token": refresh_token})


async def test_refresh_rotates_the_token(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    first = await _refresh(client, session["refresh_token"])
    assert first.status_code == 200
    rotated = first.json()
    assert rotated["refresh_token"] != session["refresh_token"]
    assert (await client.get(f"{AUTH}/me", headers=bearer(rotated))).status_code == 200

    # The old one is spent; the new one works.
    assert (await _refresh(client, session["refresh_token"])).status_code == 401
    assert (await _refresh(client, rotated["refresh_token"])).status_code == 200


async def test_a_replayed_refresh_token_revokes_every_session(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    email = unique_email()
    phone = await signup(client, email, "right-password")
    laptop = (await _login(client, email, "right-password")).json()
    rotated = (await _refresh(client, phone["refresh_token"])).json()

    # Pretend the rotation happened outside the race window.
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "UPDATE refresh_tokens SET revoked_at = now() - interval '5 minutes' "
                "WHERE replaced_by IS NOT NULL"
            )
        )

    assert (await _refresh(client, phone["refresh_token"])).status_code == 401
    assert (await _refresh(client, rotated["refresh_token"])).status_code == 401
    assert (await _refresh(client, laptop["refresh_token"])).status_code == 401


async def test_a_concurrent_refresh_does_not_sign_everyone_out(client: httpx.AsyncClient) -> None:
    email = unique_email()
    tab_one = await signup(client, email, "right-password")
    other_device = (await _login(client, email, "right-password")).json()
    rotated = (await _refresh(client, tab_one["refresh_token"])).json()

    # A second tab sends the same token a moment later: refused, no fallout.
    assert (await _refresh(client, tab_one["refresh_token"])).status_code == 401
    assert (await _refresh(client, rotated["refresh_token"])).status_code == 200
    assert (await _refresh(client, other_device["refresh_token"])).status_code == 200


async def test_an_expired_refresh_token_is_refused(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    session = await signup(client)
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "UPDATE refresh_tokens SET expires_at = now() - interval '1 second' "
                "WHERE user_id = :id"
            ),
            {"id": session["user"]["id"]},
        )
    assert (await _refresh(client, session["refresh_token"])).status_code == 401


async def test_logout_revokes_the_refresh_token(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    response = await client.post(f"{AUTH}/logout", json={"refresh_token": session["refresh_token"]})
    assert response.status_code == 204
    assert (await _refresh(client, session["refresh_token"])).status_code == 401
    # Unknown tokens get the same answer.
    unknown = await client.post(f"{AUTH}/logout", json={"refresh_token": "never-issued"})
    assert unknown.status_code == 204


# --- roles ----------------------------------------------------------------

_roles_app = FastAPI()


@_roles_app.get("/admin-only")
async def _admin_only(user: Annotated[User, Depends(require_admin)]) -> dict[str, str]:
    return {"ok": str(user.id)}


@_roles_app.get("/moderators")
async def _moderators(user: Annotated[User, Depends(require_moderator)]) -> dict[str, str]:
    return {"ok": str(user.id)}


async def test_role_checks(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    member = await signup(client)
    admin = await signup(client)
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO user_roles (user_id, role) VALUES (:id, 'admin')"),
            {"id": admin["user"]["id"]},
        )

    transport = httpx.ASGITransport(app=_roles_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as roles:
        assert (await roles.get("/admin-only")).status_code == 401
        assert (await roles.get("/admin-only", headers=bearer(member))).status_code == 403
        assert (await roles.get("/moderators", headers=bearer(member))).status_code == 403
        assert (await roles.get("/admin-only", headers=bearer(admin))).status_code == 200
        assert (await roles.get("/moderators", headers=bearer(admin))).status_code == 200

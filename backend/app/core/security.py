"""Passwords and tokens (MIGRATION_PLAN.md §4).

Passwords: new hashes are argon2. Users copied from Supabase have bcrypt
hashes (`$2a$10$...`); they still verify, and `verify_password` returns an
argon2 replacement the caller stores, so each account moves to argon2 on its
next login.

Tokens: a short-lived JWT access token, plus an opaque refresh token. Only the
refresh token's SHA-256 hash is stored, so a database leak doesn't hand out
working sessions.
"""

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher
from pwdlib.hashers.bcrypt import BcryptHasher

from app.core.config import settings

# The first hasher is used for new hashes; the others only verify.
_password_hash = PasswordHash((Argon2Hasher(), BcryptHasher()))

ACCESS_TOKEN_TYPE = "access"


def hash_password(password: str) -> str:
    return _password_hash.hash(password)


def verify_password(password: str, hashed: str) -> tuple[bool, str | None]:
    """Returns (valid, new_hash). `new_hash` is set when the stored hash is
    bcrypt or uses outdated argon2 settings, and should replace it."""
    return _password_hash.verify_and_update(password, hashed)


def create_access_token(user_id: uuid.UUID) -> tuple[str, int]:
    """Returns the token and its lifetime in seconds."""
    now = datetime.now(UTC)
    lifetime = timedelta(minutes=settings.access_token_minutes)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "type": ACCESS_TOKEN_TYPE,
        "iat": now,
        "exp": now + lifetime,
    }
    token = jwt.encode(payload, settings.jwt_secret, algorithm="HS256")
    return token, int(lifetime.total_seconds())


class InvalidTokenError(Exception):
    pass


def decode_access_token(token: str) -> uuid.UUID:
    """Returns the user id, or raises InvalidTokenError."""
    try:
        payload = jwt.decode(
            token, settings.jwt_secret, algorithms=["HS256"], options={"require": ["exp", "sub"]}
        )
        if payload.get("type") != ACCESS_TOKEN_TYPE:
            raise InvalidTokenError("not an access token")
        return uuid.UUID(payload["sub"])
    except (jwt.PyJWTError, ValueError) as exc:
        raise InvalidTokenError(str(exc)) from exc


def new_refresh_token() -> tuple[str, str, datetime]:
    """Returns (token for the client, hash to store, expiry)."""
    token = secrets.token_urlsafe(48)
    expires_at = datetime.now(UTC) + timedelta(days=settings.refresh_token_days)
    return token, hash_refresh_token(token), expires_at


def hash_refresh_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()

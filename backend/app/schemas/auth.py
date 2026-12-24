"""Request and response bodies for /auth."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.models.users import AppRole

# New passwords need at least 8 characters, the usual floor (pages/Auth.tsx asks
# for the same). Sign-in has no minimum, so older 6-character passwords from
# Supabase still work.
PASSWORD_MIN = 8
# Long enough for any passphrase, short enough that hashing can't be abused.
PASSWORD_MAX = 256


class SignupRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=PASSWORD_MIN, max_length=PASSWORD_MAX)
    pseudonym: str | None = Field(default=None, max_length=100)
    # The language the page was in, for the confirmation email and profile.
    language: Literal["en", "ms", "ta"] | None = None


class LoginRequest(BaseModel):
    email: EmailStr
    # No minimum: a wrong password must get the same 401 as any other.
    password: str = Field(max_length=PASSWORD_MAX)


class GoogleSignInRequest(BaseModel):
    # The ID token Google's sign-in button gives the page (#168).
    credential: str = Field(min_length=1, max_length=4096)


class EmailTokenRequest(BaseModel):
    # The token from a confirmation or reset link (#145).
    token: str = Field(min_length=1, max_length=200)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=PASSWORD_MIN, max_length=PASSWORD_MAX)


class PasswordChangeRequest(BaseModel):
    """Changes the signed-in member's password, with the current one, or adds
    one to an account made with Google, with a fresh Google ID token (#260)."""

    model_config = ConfigDict(extra="forbid")

    new_password: str = Field(min_length=PASSWORD_MIN, max_length=PASSWORD_MAX)
    current_password: str | None = Field(default=None, max_length=PASSWORD_MAX)
    google_credential: str | None = Field(default=None, min_length=1, max_length=4096)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=1, max_length=200)


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    roles: list[AppRole]
    created_at: datetime
    # False for an account that only signs in with Google (#168).
    has_password: bool = True
    # #145: true while the address is unconfirmed and the server can send
    # the link; the app then shows a banner and the community asks first.
    needs_email_confirmation: bool = False


class SessionResponse(BaseModel):
    """Field names follow Supabase's session object, so the frontend changes
    as little as possible."""

    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserRead

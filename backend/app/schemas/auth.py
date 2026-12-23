"""Request and response bodies for /auth."""

import uuid
from datetime import datetime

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


class LoginRequest(BaseModel):
    email: EmailStr
    # No minimum: a wrong password must get the same 401 as any other.
    password: str = Field(max_length=PASSWORD_MAX)


class GoogleSignInRequest(BaseModel):
    # The ID token Google's sign-in button gives the page (#168).
    credential: str = Field(min_length=1, max_length=4096)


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


class SessionResponse(BaseModel):
    """Field names follow Supabase's session object, so the frontend changes
    as little as possible."""

    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserRead

"""Accounts, sessions and roles.

`users` replaces Supabase's `auth.users`: same ids, so every copied row keeps
its owner. `password_hash` holds the bcrypt hash copied from
`auth.users.encrypted_password` until the user's next login rehashes it to
argon2 (MIGRATION_PLAN.md §4). It is empty for an account that only signs in
with Google (#168); `google_accounts` links those.
"""

import enum
import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Enum,
    ForeignKey,
    Index,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import CITEXT, TIMESTAMP, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UUIDPk, created_at_optional, created_at_required, updated_at_required


class AppRole(enum.StrEnum):
    admin = "admin"
    moderator = "moderator"
    user = "user"


app_role_enum = Enum(
    AppRole,
    name="app_role",
    values_callable=lambda e: [m.value for m in e],
)


class User(UUIDPk, Base):
    __tablename__ = "users"

    email: Mapped[str] = mapped_column(CITEXT, nullable=False, unique=True)
    password_hash: Mapped[str | None] = mapped_column(Text)
    email_confirmed_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    last_sign_in_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_at: Mapped[datetime] = created_at_required()
    updated_at: Mapped[datetime] = updated_at_required()


class GoogleAccount(Base):
    """A Google account linked to a user (#168), one to one. `sub` is Google's
    id for the account and never changes; the email can, so it is kept only
    as a note of what Google said at the last sign-in."""

    __tablename__ = "google_accounts"

    sub: Mapped[str] = mapped_column(Text, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    email: Mapped[str] = mapped_column(CITEXT, nullable=False)
    created_at: Mapped[datetime] = created_at_required()


class EmailToken(UUIDPk, Base):
    """A single-use link sent by email (#145): `confirm` proves the address,
    `reset` sets a new password. Only a SHA-256 hash of the token is kept.
    `email` is the address it was sent to, so a link stops working if the
    account's email changes."""

    __tablename__ = "email_tokens"
    __table_args__ = (
        CheckConstraint("purpose IN ('confirm', 'reset')", name="purpose"),
        Index("idx_email_tokens_user_purpose", "user_id", "purpose"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    purpose: Mapped[str] = mapped_column(Text, nullable=False)
    token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    email: Mapped[str] = mapped_column(CITEXT, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(TIMESTAMP(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    created_at: Mapped[datetime] = created_at_required()


class RefreshToken(UUIDPk, Base):
    """One row per issued refresh token. Only a SHA-256 hash of the token is
    stored. Rotation links each token to the one that replaced it, so reuse of
    a revoked token can revoke the whole chain (MIGRATION_PLAN.md §4)."""

    __tablename__ = "refresh_tokens"
    __table_args__ = (Index("idx_refresh_tokens_user_id", "user_id"),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(TIMESTAMP(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    replaced_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("refresh_tokens.id", ondelete="SET NULL")
    )
    user_agent: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = created_at_required()


class LoginAttempt(UUIDPk, Base):
    """One row per login attempt, for throttling (app/services/login_throttle.py).
    Not tied to a user: attempts on unknown emails count too."""

    __tablename__ = "login_attempts"
    __table_args__ = (
        Index("idx_login_attempts_email_created", "email", "created_at"),
        Index("idx_login_attempts_ip_created", "ip", "created_at"),
    )

    email: Mapped[str] = mapped_column(CITEXT, nullable=False)
    ip: Mapped[str] = mapped_column(Text, nullable=False)
    succeeded: Mapped[bool] = mapped_column(Boolean, nullable=False)
    created_at: Mapped[datetime] = created_at_required()


class UserRole(UUIDPk, Base):
    __tablename__ = "user_roles"
    __table_args__ = (
        UniqueConstraint("user_id", "role"),
        Index("idx_user_roles_role", "role"),
        Index("idx_user_roles_user_id", "user_id"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    role: Mapped[AppRole] = mapped_column(app_role_enum, nullable=False)
    created_at: Mapped[datetime | None] = created_at_optional()

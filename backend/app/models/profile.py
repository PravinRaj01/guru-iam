"""Profiles and community presence."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Index, Integer, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB, TIMESTAMP, UUID
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql.elements import conv

from app.db.base import Base, created_at_required, updated_at_required

ADDICTION_TYPES = (
    "alcohol",
    "drugs",
    "smoking",
    "pornography",
    "gambling",
    "gaming",
    "other",
)  # "food" was removed (#67): an abstinence app can reward restricting
LANGUAGES = ("en", "ms", "ta")

_DEFAULT_PRIVACY = (
    """'{"share_journal": false, "share_check_ins": false, "share_milestones": false}'::jsonb"""
)
_DEFAULT_NOTIFICATIONS = (
    "jsonb_build_object('daily_reminder', true, 'daily_reminder_time', '09:00', "
    "'weekly_report', true, 'weekly_report_day', 'monday', 'milestone_alerts', true, "
    "'supporter_updates', false)"
)


def _in_list(column: str, values: tuple[str, ...]) -> str:
    quoted = ", ".join(f"'{v}'" for v in values)
    return f"{column} IN ({quoted})"


class Profile(Base):
    """One per user; `id` is the user's id. The server sets XP, streaks and
    the level (#35, #244); `level_celebrated` is the last level a client
    showed the level-up moment for."""

    __tablename__ = "profiles"
    __table_args__ = (
        CheckConstraint(_in_list("preferred_language", LANGUAGES), name="preferred_language"),
        CheckConstraint(
            f"addiction_type IS NULL OR {_in_list('addiction_type', ADDICTION_TYPES)}",
            name=conv("valid_addiction_type"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    pseudonym: Mapped[str | None] = mapped_column(Text)
    sobriety_start_date: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), nullable=False, server_default=func.now()
    )
    created_at: Mapped[datetime] = created_at_required()
    updated_at: Mapped[datetime] = updated_at_required()
    privacy_settings: Mapped[dict[str, Any] | None] = mapped_column(
        JSONB, server_default=text(_DEFAULT_PRIVACY)
    )
    addiction_type: Mapped[str | None] = mapped_column(Text)
    background_image_url: Mapped[str | None] = mapped_column(Text)
    onboarding_completed: Mapped[bool | None] = mapped_column(Boolean, server_default=text("false"))
    xp: Mapped[int | None] = mapped_column(Integer, server_default=text("0"))
    level: Mapped[int | None] = mapped_column(Integer, server_default=text("1"))
    level_celebrated: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    points: Mapped[int | None] = mapped_column(Integer, server_default=text("0"))
    current_streak: Mapped[int | None] = mapped_column(Integer, server_default=text("0"))
    longest_streak: Mapped[int | None] = mapped_column(Integer, server_default=text("0"))
    last_check_in: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    notification_preferences: Mapped[dict[str, Any] | None] = mapped_column(
        JSONB, server_default=text(_DEFAULT_NOTIFICATIONS)
    )
    preferred_language: Mapped[str | None] = mapped_column(Text, server_default=text("'en'::text"))


class OnlineMember(Base):
    """Heartbeat rows for the community's "online now" count."""

    __tablename__ = "online_members"
    __table_args__ = (Index("idx_online_members_last_seen", "last_seen"),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    last_seen: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), nullable=False, server_default=func.now()
    )

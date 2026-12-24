"""Biometric readings. Written by the wearable sync (Google Health API from
Part 8, MIGRATION_PLAN.md §8a) and by the app's Health Connect or HealthKit
sync (#249); Fitbit wrote them before its API shut down.

`fitbit_tokens` is not part of the baseline: its tokens are dead. Part 8
replaces it with `health_connections` (migration 0006).
"""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, Numeric, Text, func, text
from sqlalchemy.dialects.postgresql import ARRAY, TIMESTAMP, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UUIDPk, created_at_required, updated_at_required


class BiometricLog(UUIDPk, Base):
    __tablename__ = "biometric_logs"
    __table_args__ = (
        CheckConstraint("stress_level >= 1 AND stress_level <= 10", name="stress_level"),
        Index("idx_biometric_logs_user_date", "user_id", text("logged_at DESC")),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    heart_rate: Mapped[int | None] = mapped_column(Integer)
    sleep_hours: Mapped[Decimal | None] = mapped_column(Numeric(4, 2))
    steps: Mapped[int | None] = mapped_column(Integer)
    stress_level: Mapped[int | None] = mapped_column(Integer)
    hrv: Mapped[int | None] = mapped_column(Integer)
    blood_oxygen: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    source: Mapped[str | None] = mapped_column(Text, server_default=text("'manual'::text"))
    notes: Mapped[str | None] = mapped_column(Text)
    logged_at: Mapped[datetime | None] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now()
    )
    created_at: Mapped[datetime] = created_at_required()


class HealthConnection(Base):
    """A user's link to the Google Health API (MIGRATION_PLAN.md §8a), one per
    user. Both tokens are Fernet-encrypted with HEALTH_TOKEN_KEY. `status` is
    `needs_reconnect` once Google refuses the refresh token; the user then goes
    through Google's consent screen again. `ai_consent_at` is when the user
    agreed that the shared AI models may receive these readings (#106); while
    it's null they stay out of every prompt unless the user's own model answers."""

    __tablename__ = "health_connections"
    __table_args__ = (
        CheckConstraint("status IN ('active', 'needs_reconnect')", name="valid_health_status"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    provider: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=text("'google_health'::text")
    )
    health_user_id: Mapped[str | None] = mapped_column(Text)
    refresh_token_enc: Mapped[str] = mapped_column(Text, nullable=False)
    access_token_enc: Mapped[str | None] = mapped_column(Text)
    access_token_expires_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    granted_scopes: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, server_default=text("'{}'::text[]")
    )
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("'active'::text"))
    connected_at: Mapped[datetime] = created_at_required()
    last_synced_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    ai_consent_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    updated_at: Mapped[datetime] = updated_at_required()


PHONE_PLATFORMS = ("health_connect", "healthkit")


class PhoneHealthLink(Base):
    """A member's Health Connect (Android) or HealthKit (iOS) sync, one per
    platform (#249). The phone reads the summaries and posts them; this row
    holds when the member connected, the last sync and their AI choice, which
    works as on `health_connections` (#106). The platform is also the
    `source` of the readings it writes."""

    __tablename__ = "phone_health_links"
    __table_args__ = (
        CheckConstraint(
            "platform IN (" + ", ".join(f"'{p}'" for p in PHONE_PLATFORMS) + ")", name="platform"
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    platform: Mapped[str] = mapped_column(Text, primary_key=True)
    connected_at: Mapped[datetime] = created_at_required()
    last_synced_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    ai_consent_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    updated_at: Mapped[datetime] = updated_at_required()

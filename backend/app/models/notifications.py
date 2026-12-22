"""Web push subscriptions, the delivery log that stops duplicate sends, and
the in-app notification list behind the top-bar bell (#143)."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB, TIMESTAMP, UUID
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql.elements import conv

from app.db.base import Base, UUIDPk, created_at_required, updated_at_required

# What the bell can show. The app writes the words from `type` and `data`,
# in the member's language; push text is built separately on the server.
NOTIFICATION_TYPES = ("daily_reminder", "weekly_report", "milestone_alert", "coach_check_in")


class PushSubscription(UUIDPk, Base):
    """One subscription per user (unique `user_id`), as in the live schema."""

    __tablename__ = "push_subscriptions"
    __table_args__ = (Index("idx_push_subscriptions_user_id", "user_id"),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    endpoint: Mapped[str] = mapped_column(Text, nullable=False)
    p256dh: Mapped[str] = mapped_column(Text, nullable=False)
    auth: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = created_at_required()
    updated_at: Mapped[datetime] = updated_at_required()


class NotificationDelivery(UUIDPk, Base):
    """`user_id` has no foreign key in the live schema."""

    __tablename__ = "notification_deliveries"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "dedupe_key", name=conv("notification_deliveries_user_dedupe_unique")
        ),
        Index("idx_notification_deliveries_created_at", "created_at"),
        Index("idx_notification_deliveries_user_type", "user_id", "type"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    type: Mapped[str] = mapped_column(Text, nullable=False)
    scheduled_for: Mapped[datetime] = mapped_column(TIMESTAMP(timezone=True), nullable=False)
    dedupe_key: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = created_at_required()


class Notification(UUIDPk, Base):
    """One item in the member's bell. `dedupe_key` matches the delivery log's,
    so a push retried in the next run doesn't add a second row."""

    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint(
            "type IN (" + ", ".join(f"'{t}'" for t in NOTIFICATION_TYPES) + ")", name="type"
        ),
        UniqueConstraint("user_id", "dedupe_key", name=conv("notifications_user_dedupe_unique")),
        Index("idx_notifications_user_date", "user_id", text("created_at DESC")),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    type: Mapped[str] = mapped_column(Text, nullable=False)
    data: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    url: Mapped[str] = mapped_column(Text, nullable=False)
    dedupe_key: Mapped[str] = mapped_column(Text, nullable=False)
    read_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    created_at: Mapped[datetime] = created_at_required()

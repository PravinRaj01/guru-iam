"""Web push subscriptions and the delivery log that stops duplicate sends."""

import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Index, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import TIMESTAMP, UUID
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql.elements import conv

from app.db.base import Base, UUIDPk, created_at_required, updated_at_required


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

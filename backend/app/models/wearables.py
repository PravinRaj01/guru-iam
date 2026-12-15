"""Biometric readings. Written by the wearable sync (Google Health API from
Part 8, MIGRATION_PLAN.md §8a); Fitbit wrote them before its API shut down.

`fitbit_tokens` is not part of the baseline: its tokens are dead, and Part 8
adds `health_connections` in its own migration.
"""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, Numeric, Text, func, text
from sqlalchemy.dialects.postgresql import TIMESTAMP, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UUIDPk, created_at_required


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

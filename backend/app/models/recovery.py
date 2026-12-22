"""Daily recovery tracking: check-ins, relapses, triggers, reflections,
motivations, coping activities and uses, and supporters."""

import uuid
from datetime import datetime

from sqlalchemy import (
    ARRAY,
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import TIMESTAMP, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UUIDPk, created_at_required


def _owner() -> Mapped[uuid.UUID]:
    return mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )


class CheckIn(UUIDPk, Base):
    __tablename__ = "check_ins"
    __table_args__ = (
        CheckConstraint("urge_intensity >= 0 AND urge_intensity <= 10", name="urge_intensity"),
    )

    user_id: Mapped[uuid.UUID] = _owner()
    mood: Mapped[str] = mapped_column(Text, nullable=False)
    urge_intensity: Mapped[int | None] = mapped_column(Integer)
    notes: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = created_at_required()


class Relapse(UUIDPk, Base):
    __tablename__ = "relapses"

    user_id: Mapped[uuid.UUID] = _owner()
    relapse_date: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), nullable=False, server_default=func.now()
    )
    notes: Mapped[str | None] = mapped_column(Text)
    triggers: Mapped[list[str] | None] = mapped_column(ARRAY(Text))
    created_at: Mapped[datetime] = created_at_required()


class Trigger(UUIDPk, Base):
    __tablename__ = "triggers"
    __table_args__ = (CheckConstraint("intensity >= 0 AND intensity <= 10", name="intensity"),)

    user_id: Mapped[uuid.UUID] = _owner()
    trigger_type: Mapped[str] = mapped_column(Text, nullable=False)
    location: Mapped[str | None] = mapped_column(Text)
    situation: Mapped[str | None] = mapped_column(Text)
    intensity: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = created_at_required()


class Reflection(UUIDPk, Base):
    __tablename__ = "reflections"

    user_id: Mapped[uuid.UUID] = _owner()
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    response: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = created_at_required()


class Motivation(UUIDPk, Base):
    __tablename__ = "motivations"

    user_id: Mapped[uuid.UUID] = _owner()
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = created_at_required()


class CopingActivity(UUIDPk, Base):
    __tablename__ = "coping_activities"

    user_id: Mapped[uuid.UUID] = _owner()
    activity_name: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(Text, nullable=False)
    helpful: Mapped[bool | None] = mapped_column(Boolean, server_default=text("true"))
    times_used: Mapped[int | None] = mapped_column(Integer, server_default=text("0"))
    created_at: Mapped[datetime] = created_at_required()


class CopingUse(UUIDPk, Base):
    """One finished coping exercise (#148), so today's plan can tick it off.
    `name` says which meditation or strategy, where there's a choice."""

    __tablename__ = "coping_uses"
    __table_args__ = (
        CheckConstraint("tool IN ('breathing', 'meditation', 'strategy')", name="tool"),
        Index("idx_coping_uses_user_date", "user_id", text("created_at DESC")),
    )

    user_id: Mapped[uuid.UUID] = _owner()
    tool: Mapped[str] = mapped_column(Text, nullable=False)
    name: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = created_at_required()


class Supporter(UUIDPk, Base):
    __tablename__ = "supporters"

    user_id: Mapped[uuid.UUID] = _owner()
    supporter_email: Mapped[str] = mapped_column(Text, nullable=False)
    supporter_name: Mapped[str | None] = mapped_column(Text)
    access_level: Mapped[str | None] = mapped_column(Text, server_default=text("'basic'::text"))
    status: Mapped[str | None] = mapped_column(Text, server_default=text("'pending'::text"))
    created_at: Mapped[datetime] = created_at_required()

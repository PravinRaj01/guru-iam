"""Proactive AI interventions, the AI call log used by the admin pages, and
users' own model settings."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import Boolean, ForeignKey, Index, Integer, Numeric, Text, text
from sqlalchemy.dialects.postgresql import JSONB, TIMESTAMP, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UUIDPk, created_at_required, updated_at_required


class AIIntervention(UUIDPk, Base):
    __tablename__ = "ai_interventions"
    __table_args__ = (
        Index(
            "idx_ai_interventions_unacknowledged",
            "user_id",
            "was_acknowledged",
            postgresql_where=text("was_acknowledged = false"),
        ),
        Index("idx_ai_interventions_user_date", "user_id", text("created_at DESC")),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    trigger_type: Mapped[str] = mapped_column(Text, nullable=False)
    risk_score: Mapped[Decimal | None] = mapped_column(Numeric(3, 2))
    message: Mapped[str] = mapped_column(Text, nullable=False)
    suggested_actions: Mapped[list[Any] | None] = mapped_column(
        JSONB, server_default=text("'[]'::jsonb")
    )
    was_acknowledged: Mapped[bool | None] = mapped_column(Boolean, server_default=text("false"))
    acknowledged_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    action_taken: Mapped[str | None] = mapped_column(Text)
    was_helpful: Mapped[bool | None] = mapped_column(Boolean)
    created_at: Mapped[datetime] = created_at_required()


class AIObservabilityLog(UUIDPk, Base):
    """`model_used` keeps old values such as `cerebras-...` and `sarvam-...`
    from before those providers were dropped (MIGRATION_PLAN.md §7)."""

    __tablename__ = "ai_observability_logs"
    __table_args__ = (
        Index("idx_ai_observability_logs_function", "function_name", text("created_at DESC")),
        Index("idx_ai_observability_logs_user_date", "user_id", text("created_at DESC")),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    function_name: Mapped[str] = mapped_column(Text, nullable=False)
    input_summary: Mapped[str | None] = mapped_column(Text)
    tools_called: Mapped[list[Any] | None] = mapped_column(
        JSONB, server_default=text("'[]'::jsonb")
    )
    tool_results: Mapped[dict[str, Any] | None] = mapped_column(
        JSONB, server_default=text("'{}'::jsonb")
    )
    response_summary: Mapped[str | None] = mapped_column(Text)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    response_time_ms: Mapped[int | None] = mapped_column(Integer)
    intervention_triggered: Mapped[bool | None] = mapped_column(
        Boolean, server_default=text("false")
    )
    intervention_type: Mapped[str | None] = mapped_column(Text)
    user_feedback: Mapped[str | None] = mapped_column(Text)
    model_used: Mapped[str | None] = mapped_column(Text)
    error_message: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = created_at_required()
    router_category: Mapped[str | None] = mapped_column(Text)
    # Attempts that failed before the answer ("groq:...: rate-limit (HTTP 429)").
    # A fallback that answered isn't an error, so it stays out of error_message.
    fallback_from: Mapped[str | None] = mapped_column(Text)
    # What the router's keyword heuristic would have chosen; rows where it
    # disagrees with the model are candidate eval cases.
    router_heuristic: Mapped[str | None] = mapped_column(Text)


class UserAIModel(Base):
    """A user's own OpenAI-compatible endpoint (AI_PLAN.md §6a). While a row
    exists, all of their AI goes there and nowhere else. Switching back to the
    shared models deletes the row, key included. The key is Fernet-encrypted
    with AI_KEYS_SECRET and never sent back to the browser."""

    __tablename__ = "user_ai_models"

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    base_url: Mapped[str] = mapped_column(Text, nullable=False)
    api_key_encrypted: Mapped[str] = mapped_column(Text, nullable=False)
    key_hint: Mapped[str] = mapped_column(Text, nullable=False)  # the key's last 4 characters
    chat_model: Mapped[str] = mapped_column(Text, nullable=False)
    transcribe_model: Mapped[str | None] = mapped_column(Text)
    json_mode: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    test_report: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    checked_at: Mapped[datetime] = mapped_column(TIMESTAMP(timezone=True), nullable=False)
    created_at: Mapped[datetime] = created_at_required()
    updated_at: Mapped[datetime] = updated_at_required()

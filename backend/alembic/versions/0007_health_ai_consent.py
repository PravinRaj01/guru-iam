"""Whether a user agreed that the shared AI models may receive their Google
Health readings (#106).

Readings Google sends are covered by Google's Limited Use rules, and the free
tiers of the shared models may keep or use what they receive. Until the user
agrees (or answers with their own model), those readings stay out of every
AI prompt. Null means no.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-22
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "health_connections",
        sa.Column("ai_consent_at", postgresql.TIMESTAMP(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("health_connections", "ai_consent_at")

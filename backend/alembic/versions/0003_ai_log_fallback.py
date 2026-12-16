"""AI log: which providers failed before the answer, and what the router's
keyword heuristic would have chosen (Part 6, #8; AI_PLAN.md §9).

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-16
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("ai_observability_logs", sa.Column("fallback_from", sa.Text(), nullable=True))
    op.add_column("ai_observability_logs", sa.Column("router_heuristic", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("ai_observability_logs", "router_heuristic")
    op.drop_column("ai_observability_logs", "fallback_from")

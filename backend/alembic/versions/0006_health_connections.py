"""Wearables through the Google Health API (Part 8, #10; MIGRATION_PLAN.md §8a).

Replaces Supabase's `fitbit_tokens`, which was never part of the baseline: the
Fitbit Web API is shut down, so its tokens are dead and not copied.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-20
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "health_connections",
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column(
            "provider", sa.Text(), server_default=sa.text("'google_health'::text"), nullable=False
        ),
        sa.Column("health_user_id", sa.Text(), nullable=True),
        sa.Column("refresh_token_enc", sa.Text(), nullable=False),
        sa.Column("access_token_enc", sa.Text(), nullable=True),
        sa.Column(
            "access_token_expires_at", postgresql.TIMESTAMP(timezone=True), nullable=True
        ),
        sa.Column(
            "granted_scopes",
            postgresql.ARRAY(sa.Text()),
            server_default=sa.text("'{}'::text[]"),
            nullable=False,
        ),
        sa.Column("status", sa.Text(), server_default=sa.text("'active'::text"), nullable=False),
        sa.Column(
            "connected_at",
            postgresql.TIMESTAMP(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("last_synced_at", postgresql.TIMESTAMP(timezone=True), nullable=True),
        sa.Column(
            "updated_at",
            postgresql.TIMESTAMP(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('active', 'needs_reconnect')", name=op.f("valid_health_status")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("health_connections_user_id_fkey"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("health_connections_pkey")),
    )


def downgrade() -> None:
    op.drop_table("health_connections")

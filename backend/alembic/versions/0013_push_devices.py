"""Phones' push tokens and the Expo tickets waiting for a receipt (#236).

`push_devices` holds one Expo push token per phone, several per member.
`push_tickets` keeps each ticket until /cron/cleanup reads its receipt, which
is what says a phone is gone for good.

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-24
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0013"
down_revision: str | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "push_devices",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("token", sa.Text(), nullable=False),
        sa.Column("platform", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "last_seen_at",
            postgresql.TIMESTAMP(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "platform IN ('android', 'ios')", name=op.f("push_devices_platform_check")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("push_devices_user_id_fkey"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("push_devices_pkey")),
        sa.UniqueConstraint("token", name=op.f("push_devices_token_key")),
    )
    op.create_index("idx_push_devices_user_id", "push_devices", ["user_id"])

    op.create_table(
        "push_tickets",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("device_id", sa.UUID(), nullable=False),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["device_id"],
            ["push_devices.id"],
            name=op.f("push_tickets_device_id_fkey"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("push_tickets_pkey")),
    )
    op.create_index("idx_push_tickets_device_id", "push_tickets", ["device_id"])
    op.create_index("idx_push_tickets_created_at", "push_tickets", ["created_at"])


def downgrade() -> None:
    op.drop_index("idx_push_tickets_created_at", table_name="push_tickets")
    op.drop_index("idx_push_tickets_device_id", table_name="push_tickets")
    op.drop_table("push_tickets")
    op.drop_index("idx_push_devices_user_id", table_name="push_devices")
    op.drop_table("push_devices")

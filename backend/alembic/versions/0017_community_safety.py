"""Community safety: reports, blocks and hidden posts (#289).

- `community_reports`: a member reports a post or a comment, once each, with
  a reason. Open until a moderator acts.
- `community_blocks`: neither member then sees the other's posts or comments.
- `hidden_at` on posts and comments: set when enough members report one, or
  when a moderator hides it.

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-25
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0017"
down_revision: str | None = "0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    for table in ("community_interactions", "community_comments"):
        op.add_column(table, sa.Column("hidden_at", postgresql.TIMESTAMP(timezone=True)))

    op.create_table(
        "community_reports",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("reporter_id", sa.UUID(), nullable=False),
        sa.Column("interaction_id", sa.UUID()),
        sa.Column("comment_id", sa.UUID()),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("details", sa.Text()),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("resolved_at", postgresql.TIMESTAMP(timezone=True)),
        sa.Column("resolved_by", sa.UUID()),
        sa.CheckConstraint(
            "(interaction_id IS NULL) <> (comment_id IS NULL)",
            name=op.f("ck_community_reports_one_target"),
        ),
        sa.CheckConstraint(
            "reason IN ('harassment', 'unsafe', 'spam', 'other')",
            name=op.f("ck_community_reports_reason"),
        ),
        sa.CheckConstraint(
            "char_length(details) <= 300", name=op.f("ck_community_reports_details_length")
        ),
        sa.ForeignKeyConstraint(["reporter_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["interaction_id"], ["community_interactions.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["comment_id"], ["community_comments.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["resolved_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("reporter_id", "interaction_id"),
        sa.UniqueConstraint("reporter_id", "comment_id"),
    )
    op.create_index(
        "idx_community_reports_open",
        "community_reports",
        ["created_at"],
        postgresql_where=sa.text("resolved_at IS NULL"),
    )
    op.create_index("idx_community_reports_interaction", "community_reports", ["interaction_id"])
    op.create_index("idx_community_reports_comment", "community_reports", ["comment_id"])

    op.create_table(
        "community_blocks",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("blocker_id", sa.UUID(), nullable=False),
        sa.Column("blocked_id", sa.UUID(), nullable=False),
        sa.Column("anonymous", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("blocker_id <> blocked_id", name=op.f("ck_community_blocks_not_self")),
        sa.ForeignKeyConstraint(["blocker_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["blocked_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("blocker_id", "blocked_id"),
    )
    op.create_index("idx_community_blocks_blocked", "community_blocks", ["blocked_id"])


def downgrade() -> None:
    op.drop_table("community_blocks")
    op.drop_table("community_reports")
    for table in ("community_interactions", "community_comments"):
        op.drop_column(table, "hidden_at")

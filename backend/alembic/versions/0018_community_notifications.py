"""Community notifications (#292): the bell can hold a comment on your post
and the loves it got.

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-25
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0018"
down_revision: str | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

BEFORE = "'daily_reminder', 'weekly_report', 'milestone_alert', 'coach_check_in'"
AFTER = BEFORE + ", 'community_comment', 'community_love'"


def _types(values: str) -> None:
    op.drop_constraint(op.f("notifications_type_check"), "notifications", type_="check")
    op.create_check_constraint(
        op.f("notifications_type_check"), "notifications", f"type IN ({values})"
    )


def upgrade() -> None:
    _types(AFTER)


def downgrade() -> None:
    op.execute("DELETE FROM notifications WHERE type IN ('community_comment', 'community_love')")
    _types(BEFORE)

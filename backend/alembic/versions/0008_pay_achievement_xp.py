"""Pay the XP of achievements already earned (#173).

Every achievement showed "+N XP", but earning one never added it to the
profile, in the Supabase app or after the move. `award_earned` pays it from
now on; this pays it once for everything earned before. Levels follow by
themselves: the app works them out from total XP on the next visit.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-22
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_EARNED = """
    SELECT ua.user_id, SUM(COALESCE(a.xp_reward, 0)) AS total
    FROM user_achievements ua
    JOIN achievements a ON a.id = ua.achievement_id
    GROUP BY ua.user_id
"""


def upgrade() -> None:
    op.execute(
        f"""
        UPDATE profiles p
        SET xp = COALESCE(p.xp, 0) + earned.total
        FROM ({_EARNED}) AS earned
        WHERE p.id = earned.user_id AND earned.total > 0
        """
    )


def downgrade() -> None:
    op.execute(
        f"""
        UPDATE profiles p
        SET xp = GREATEST(COALESCE(p.xp, 0) - earned.total, 0)
        FROM ({_EARNED}) AS earned
        WHERE p.id = earned.user_id AND earned.total > 0
        """
    )

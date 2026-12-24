"""Levels on the server: profiles.level_celebrated (#244).

The server now raises `level` with the XP. `level_celebrated` is the last
level a client showed the level-up moment for, so the web and the app show
each one once. Levels that fell behind their XP (no client opened since) are
brought up to date, and every current level counts as celebrated.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-24
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015"
down_revision: str | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _level_for_xp(xp: int) -> int:
    """As app/services/levels.py on 2026-12-24: 200 XP to level 2, then 300 more, …"""
    level, needed = 1, 200
    while xp >= needed:
        level += 1
        needed += (level + 1) * 100
    return level


def upgrade() -> None:
    op.add_column(
        "profiles",
        sa.Column("level_celebrated", sa.Integer(), server_default=sa.text("1"), nullable=False),
    )
    conn = op.get_bind()
    rows = conn.execute(sa.text("SELECT id, COALESCE(xp, 0), COALESCE(level, 1) FROM profiles"))
    for profile_id, xp, level in rows.fetchall():
        reached = max(level, _level_for_xp(xp))
        conn.execute(
            sa.text("UPDATE profiles SET level = :level, level_celebrated = :level WHERE id = :id"),
            {"level": reached, "id": profile_id},
        )


def downgrade() -> None:
    op.drop_column("profiles", "level_celebrated")

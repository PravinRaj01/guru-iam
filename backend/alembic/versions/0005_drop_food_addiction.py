"""Drop "food" from the addiction types (#67).

The app is built around abstinence: sober days, streaks, relapses and a coach
that says no. Applied to eating, that can reward restricting. No profile used
"food" (0 of 64 in the 2026-12-14 backup), so no row is changed here; a row
that still had it would make this migration fail instead of being rewritten.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-18
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

KEPT = "'alcohol', 'drugs', 'smoking', 'pornography', 'gambling', 'gaming', 'other'"
WITH_FOOD = "'alcohol', 'drugs', 'smoking', 'pornography', 'gambling', 'gaming', 'food', 'other'"


def _replace(values: str) -> None:
    op.drop_constraint(op.f("valid_addiction_type"), "profiles", type_="check")
    op.create_check_constraint(
        op.f("valid_addiction_type"),
        "profiles",
        f"addiction_type IS NULL OR addiction_type IN ({values})",
    )


def upgrade() -> None:
    _replace(KEPT)


def downgrade() -> None:
    _replace(WITH_FOOD)

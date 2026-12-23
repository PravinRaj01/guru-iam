"""Sign in with Google (#168).

An account that only signs in with Google has no password, so
users.password_hash becomes optional. google_accounts links Google's
account id (`sub`) to one user, one to one.

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-23
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column("users", "password_hash", existing_type=sa.Text(), nullable=True)
    op.create_table(
        "google_accounts",
        sa.Column("sub", sa.Text(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("email", postgresql.CITEXT(), nullable=False),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("google_accounts_user_id_fkey"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("sub", name=op.f("google_accounts_pkey")),
        sa.UniqueConstraint("user_id", name=op.f("google_accounts_user_id_key")),
    )


def downgrade() -> None:
    op.drop_table("google_accounts")
    # Google-only accounts have no password; they can't go back to NOT NULL.
    op.execute("DELETE FROM users WHERE password_hash IS NULL")
    op.alter_column("users", "password_hash", existing_type=sa.Text(), nullable=False)

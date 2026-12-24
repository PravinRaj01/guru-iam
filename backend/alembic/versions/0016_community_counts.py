"""Community feed at scale: stored counts and indexes (#290, #291).

- `community_interactions.love_count` and `comment_count` replace the two
  subqueries every feed row ran, so "most loved" and "most commented" sort on
  a column instead of counting every post's loves and comments on each load.
  Triggers keep them in step on every insert and delete, including the
  cascades when a post or a whole account goes, which application code
  wouldn't see.
- Indexes for the feed: newest first, a member's own posts, and the two
  popular sorts, so a page is an index scan instead of sorting the table.

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-25
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0016"
down_revision: str | None = "0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_COUNTERS = (
    ("community_reactions", "love_count"),
    ("community_comments", "comment_count"),
)


def upgrade() -> None:
    for _, column in _COUNTERS:
        op.add_column(
            "community_interactions",
            sa.Column(column, sa.Integer(), server_default=sa.text("0"), nullable=False),
        )
    op.execute(
        """
        UPDATE community_interactions p SET
            love_count = (SELECT count(*) FROM community_reactions r WHERE r.interaction_id = p.id),
            comment_count = (SELECT count(*) FROM community_comments c WHERE c.interaction_id = p.id)
        """
    )
    for table, column in _COUNTERS:
        op.execute(
            f"""
            CREATE FUNCTION {table}_count() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                IF TG_OP = 'INSERT' THEN
                    UPDATE community_interactions SET {column} = {column} + 1
                    WHERE id = NEW.interaction_id;
                    RETURN NEW;
                END IF;
                UPDATE community_interactions SET {column} = GREATEST({column} - 1, 0)
                WHERE id = OLD.interaction_id;
                RETURN OLD;
            END $$
            """
        )
        op.execute(
            f"CREATE TRIGGER {table}_count AFTER INSERT OR DELETE ON {table} "
            f"FOR EACH ROW EXECUTE FUNCTION {table}_count()"
        )

    op.create_index(
        "idx_community_interactions_feed",
        "community_interactions",
        [sa.text("created_at DESC"), sa.text("id DESC")],
    )
    op.create_index(
        "idx_community_interactions_user",
        "community_interactions",
        ["user_id", sa.text("created_at DESC")],
    )
    op.create_index(
        "idx_community_interactions_loves",
        "community_interactions",
        [sa.text("love_count DESC"), sa.text("created_at DESC"), sa.text("id DESC")],
    )
    op.create_index(
        "idx_community_interactions_comments",
        "community_interactions",
        [sa.text("comment_count DESC"), sa.text("created_at DESC"), sa.text("id DESC")],
    )


def downgrade() -> None:
    for name in ("comments", "loves", "user", "feed"):
        op.drop_index(f"idx_community_interactions_{name}", table_name="community_interactions")
    for table, column in _COUNTERS:
        op.execute(f"DROP TRIGGER IF EXISTS {table}_count ON {table}")
        op.execute(f"DROP FUNCTION IF EXISTS {table}_count()")
        op.drop_column("community_interactions", column)

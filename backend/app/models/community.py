"""Community feed: posts (interactions), comments and reactions.

Foreign keys are as in the live schema: posts point at both `users` and
`profiles`, comments point at `profiles`, and reactions have no user FK.
"""

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.schema import ForeignKeyConstraint
from sqlalchemy.sql.elements import conv

from app.db.base import Base, UUIDPk, created_at_optional, created_at_required

COMMENT_MAX_LENGTH = 500
REACTION_TYPES = ("love", "comment")


class CommunityInteraction(UUIDPk, Base):
    __tablename__ = "community_interactions"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id"],
            ["profiles.id"],
            name=conv("fk_community_interactions_profiles"),
            ondelete="CASCADE",
        ),
        # The feed's orders (#290): newest, a member's own, and the popular sorts.
        Index("idx_community_interactions_feed", text("created_at DESC"), text("id DESC")),
        Index("idx_community_interactions_user", "user_id", text("created_at DESC")),
        Index(
            "idx_community_interactions_loves",
            text("love_count DESC"),
            text("created_at DESC"),
            text("id DESC"),
        ),
        Index(
            "idx_community_interactions_comments",
            text("comment_count DESC"),
            text("created_at DESC"),
            text("id DESC"),
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    type: Mapped[str] = mapped_column(Text, nullable=False)
    message: Mapped[str | None] = mapped_column(Text)
    anonymous: Mapped[bool | None] = mapped_column(Boolean, server_default=text("false"))
    created_at: Mapped[datetime | None] = created_at_optional()
    # Kept in step by triggers on community_reactions and community_comments
    # (migration 0016, #291), cascades included; the app never writes them.
    love_count: Mapped[int] = mapped_column(Integer, server_default=text("0"), nullable=False)
    comment_count: Mapped[int] = mapped_column(Integer, server_default=text("0"), nullable=False)


class CommunityComment(UUIDPk, Base):
    __tablename__ = "community_comments"
    __table_args__ = (
        CheckConstraint(
            f"char_length(content) <= {COMMENT_MAX_LENGTH}", name=conv("content_length")
        ),
        Index("idx_community_comments_interaction", "interaction_id"),
        Index("idx_community_comments_user", "user_id"),
    )

    interaction_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("community_interactions.id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = created_at_required()


class CommunityReaction(UUIDPk, Base):
    """One reaction per user per post. The live schema had this unique
    constraint twice (the second named `unique_user_interaction_love`);
    the baseline keeps one."""

    __tablename__ = "community_reactions"
    __table_args__ = (
        UniqueConstraint("interaction_id", "user_id"),
        CheckConstraint("reaction_type IN ('love', 'comment')", name="reaction_type"),
        Index("idx_community_reactions_interaction_id", "interaction_id"),
        Index("idx_community_reactions_user_id", "user_id"),
    )

    interaction_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("community_interactions.id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    reaction_type: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = created_at_required()

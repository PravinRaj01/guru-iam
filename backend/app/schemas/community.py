"""Bodies for /community. Field names match the table columns, as the Supabase
queries returned them; the author sits under `public_profiles`, the name of
the view the feed used to join.

Nothing here exposes another user's id: the page only needs to know whether a
post or comment is the reader's own (`is_mine`).
"""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.models.community import COMMENT_MAX_LENGTH, REPORT_DETAILS_MAX_LENGTH

# What the app writes: a milestone from the share dialog, the automatic
# "N days" share from the sobriety counter, a support note, and a finished
# goal the member chose to share (#185).
PostType = Literal["milestone", "milestone_share", "support_given", "goal_completed"]
# What the feed and the stats count as something to celebrate.
CELEBRATIONS: tuple[str, ...] = ("milestone", "goal_completed")
POST_MAX_LENGTH = 500


class Author(BaseModel):
    pseudonym: str | None
    level: int | None
    xp: int | None


class PostRead(BaseModel):
    id: uuid.UUID
    type: str
    message: str | None
    anonymous: bool | None
    created_at: datetime | None
    # None for anonymous posts, including the reader's own.
    public_profiles: Author | None
    love_count: int
    comment_count: int
    loved_by_me: bool
    is_mine: bool


class PostCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: PostType = "milestone"
    message: str = Field(min_length=1, max_length=POST_MAX_LENGTH)
    anonymous: bool = False
    # #288: true once the writer has seen the crisis help and still wants to
    # post. Without it, text that sounds like a crisis answers 409.
    crisis_ok: bool = False


class PostUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: str = Field(min_length=1, max_length=POST_MAX_LENGTH)
    # #288: true once the writer has seen the crisis help and still wants to
    # post. Without it, text that sounds like a crisis answers 409.
    crisis_ok: bool = False


class CommentAuthor(BaseModel):
    pseudonym: str | None


class CommentRead(BaseModel):
    id: uuid.UUID
    interaction_id: uuid.UUID
    content: str
    created_at: datetime
    public_profiles: CommentAuthor | None
    is_mine: bool


class CommentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str = Field(min_length=1, max_length=COMMENT_MAX_LENGTH)
    # #288: true once the writer has seen the crisis help and still wants to
    # post. Without it, text that sounds like a crisis answers 409.
    crisis_ok: bool = False


class NewPostCount(BaseModel):
    count: int


class CommunityStats(BaseModel):
    total_members: int
    online_members: int
    milestones_this_week: int
    loves_this_week: int
    comments_this_week: int


# --- reports, blocks and moderation (#289) -----------------------------------

ReportReason = Literal["harassment", "unsafe", "spam", "other"]


class ReportCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: ReportReason
    details: str | None = Field(default=None, max_length=REPORT_DETAILS_MAX_LENGTH)


class BlockCreate(BaseModel):
    """Block whoever wrote this post or comment. The server finds the author,
    so the app never learns who wrote an anonymous one."""

    model_config = ConfigDict(extra="forbid")

    post_id: uuid.UUID | None = None
    comment_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def _one_target(self) -> "BlockCreate":
        if (self.post_id is None) == (self.comment_id is None):
            raise ValueError("Give either post_id or comment_id.")
        return self


class BlockRead(BaseModel):
    id: uuid.UUID
    # None when the block came from an anonymous post or comment.
    pseudonym: str | None
    created_at: datetime


ReportedKind = Literal["post", "comment"]


class ReportedItem(BaseModel):
    """One reported post or comment with its open reports, for moderators."""

    kind: ReportedKind
    id: uuid.UUID
    text: str | None
    # None for an anonymous post: moderators judge the words, not the writer.
    author: str | None
    anonymous: bool
    created_at: datetime | None
    hidden_at: datetime | None
    report_count: int
    reasons: dict[str, int]
    details: list[str]
    first_reported_at: datetime

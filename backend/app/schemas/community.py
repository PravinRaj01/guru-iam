"""Bodies for /community. Field names match the table columns, as the Supabase
queries returned them; the author sits under `public_profiles`, the name of
the view the feed used to join.

Nothing here exposes another user's id: the page only needs to know whether a
post or comment is the reader's own (`is_mine`).
"""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.community import COMMENT_MAX_LENGTH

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

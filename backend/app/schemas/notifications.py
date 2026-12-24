"""Bodies for /notifications, the list behind the top-bar bell (#143)."""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

NotificationType = Literal[
    "daily_reminder",
    "weekly_report",
    "milestone_alert",
    "coach_check_in",
    "community_comment",
    "community_love",
]


class NotificationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    type: NotificationType
    data: dict[str, Any]  # the numbers the app words: streak, days, counts
    url: str
    read_at: datetime | None
    created_at: datetime


class NotificationList(BaseModel):
    items: list[NotificationRead]
    unread: int  # across all of them, not only the ones returned


class MarkRead(BaseModel):
    """No ids: everything is marked read."""

    model_config = ConfigDict(extra="forbid")

    ids: list[uuid.UUID] | None = Field(default=None, max_length=100)


class MarkUnread(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ids: list[uuid.UUID] = Field(min_length=1, max_length=100)


class Unread(BaseModel):
    unread: int

"""Bodies for /goals, /goal-completions and /achievements. Field names match
the table columns, as the Supabase queries returned them."""

import uuid
from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class GoalRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    title: str
    description: str | None
    target_days: int | None
    completed: bool | None
    created_at: datetime
    start_date: datetime | None
    end_date: datetime | None
    progress: int | None


class GoalCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    target_days: int | None = Field(default=None, ge=0, le=3650)
    start_date: datetime | None = None
    end_date: datetime | None = None


class GoalUpdate(BaseModel):
    """Only the fields sent are changed (PATCH)."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    target_days: int | None = Field(default=None, ge=0, le=3650)
    start_date: datetime | None = None
    end_date: datetime | None = None
    completed: bool | None = None
    progress: int | None = Field(default=None, ge=0, le=100)


# Goal columns that refuse an explicit null in a PATCH.
GOAL_REQUIRED_FIELDS = {"title", "completed"}


class GoalCompletionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    goal_id: uuid.UUID
    user_id: uuid.UUID
    completion_date: date
    created_at: datetime | None


class GoalCompletionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    completion_date: date


class AchievementProgress(BaseModel):
    """The user's totals for each achievement rule, all "at least N"."""

    check_ins: int
    completed_goals: int
    journal_entries: int
    days_sober: int
    streak: int


class AchievementRead(BaseModel):
    """A catalogue entry, with `earned_at` set when the user has earned it."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    description: str
    icon: str
    category: str
    requirements: dict[str, Any]
    xp_reward: int
    created_at: datetime | None
    earned_at: datetime | None = None

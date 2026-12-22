"""Bodies for /check-ins, /relapses and /coping-activities. Field names match
the table columns, as the Supabase queries returned them."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class CheckInRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    mood: str
    urge_intensity: int | None
    notes: str | None
    created_at: datetime


class CheckInCreated(CheckInRead):
    """A new check-in and what it earned (#35)."""

    xp_awarded: int
    streak_bonus: int
    current_streak: int
    longest_streak: int


class CheckInCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mood: str = Field(min_length=1, max_length=50)
    urge_intensity: int | None = Field(default=None, ge=0, le=10)
    notes: str | None = Field(default=None, max_length=5000)


class RelapseRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    relapse_date: datetime
    notes: str | None
    triggers: list[str] | None
    created_at: datetime


class RelapseCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Defaults to now on the server when left out.
    relapse_date: datetime | None = None
    notes: str | None = Field(default=None, max_length=5000)
    triggers: list[str] | None = Field(default=None, max_length=50)


class CopingActivityRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    activity_name: str
    category: str
    helpful: bool | None
    times_used: int | None
    created_at: datetime


class CopingUseCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tool: Literal["breathing", "meditation", "strategy"]
    name: str | None = Field(default=None, max_length=200)


class CopingUseRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tool: str
    name: str | None
    created_at: datetime

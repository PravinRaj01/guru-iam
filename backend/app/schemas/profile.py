"""Bodies for /profiles. Field names match the `profiles` columns, so the
frontend keeps reading the same keys it read from Supabase."""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

AddictionType = Literal[
    "alcohol", "drugs", "smoking", "pornography", "gambling", "gaming", "food", "other"
]
Language = Literal["en", "ms", "ta"]


class ProfileRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    pseudonym: str | None
    sobriety_start_date: datetime
    created_at: datetime
    updated_at: datetime
    privacy_settings: dict[str, Any] | None
    addiction_type: str | None
    background_image_url: str | None
    onboarding_completed: bool | None
    xp: int | None
    level: int | None
    points: int | None
    current_streak: int | None
    longest_streak: int | None
    last_check_in: datetime | None
    notification_preferences: dict[str, Any] | None
    preferred_language: str | None


class ProfileUpdate(BaseModel):
    """Only the fields sent are changed (PATCH)."""

    model_config = ConfigDict(extra="forbid")

    pseudonym: str | None = Field(default=None, max_length=100)
    addiction_type: AddictionType | None = None
    sobriety_start_date: datetime | None = None
    privacy_settings: dict[str, Any] | None = None
    notification_preferences: dict[str, Any] | None = None
    preferred_language: Language | None = None
    onboarding_completed: bool | None = None
    background_image_url: str | None = Field(default=None, max_length=2048)

    # The browser still computes XP, level and streaks after a check-in
    # (CheckIn.tsx, useLevelUp), exactly as Supabase RLS allowed. #13 moves
    # that calculation to the server and removes these from the update body.
    xp: int | None = Field(default=None, ge=0)
    level: int | None = Field(default=None, ge=1)
    points: int | None = Field(default=None, ge=0)
    current_streak: int | None = Field(default=None, ge=0)
    longest_streak: int | None = Field(default=None, ge=0)
    last_check_in: datetime | None = None


# Columns that may be set to null; the rest refuse an explicit null.
NULLABLE_UPDATE_FIELDS = {
    "pseudonym",
    "addiction_type",
    "privacy_settings",
    "notification_preferences",
    "background_image_url",
    "last_check_in",
}

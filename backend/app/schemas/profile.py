"""Bodies for /profiles. Field names match the `profiles` columns, so the
frontend keeps reading the same keys it read from Supabase."""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

AddictionType = Literal["alcohol", "drugs", "smoking", "pornography", "gambling", "gaming", "other"]
Language = Literal["en", "ms", "ta"]

# A built-in background shipped in public/backgrounds/ (#120). Uploads are gone,
# so an outside address is refused: the page would otherwise load whatever the
# profile names.
BACKGROUND_PATTERN = r"^/backgrounds/[a-z]+\.svg$"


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
    level_celebrated: int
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
    background_image_url: str | None = Field(
        default=None, max_length=64, pattern=BACKGROUND_PATTERN
    )

    # XP, streaks and last_check_in are set only by POST /check-ins (#35), and
    # the level follows the XP on the server (#244), so they aren't changed
    # here. `level` is still accepted and then ignored, because web tabs and
    # app builds from before #244 send it. Nothing writes points yet.
    level: int | None = Field(default=None, ge=1)
    points: int | None = Field(default=None, ge=0)


class LevelUp(BaseModel):
    """The answer to claiming the level-up moment: `celebrate` is true for
    the first client to ask after a new level, and false for every other."""

    celebrate: bool
    from_level: int
    to_level: int


# Columns that may be set to null; the rest refuse an explicit null.
NULLABLE_UPDATE_FIELDS = {
    "pseudonym",
    "addiction_type",
    "privacy_settings",
    "notification_preferences",
    "background_image_url",
}

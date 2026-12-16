"""Bodies for /biometric-logs. Field names match the table columns, as the
Supabase queries returned them; numeric columns come back as numbers."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class BiometricLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    heart_rate: int | None
    sleep_hours: float | None
    steps: int | None
    stress_level: int | None
    hrv: int | None
    blood_oxygen: float | None
    source: str | None
    notes: str | None
    logged_at: datetime | None
    created_at: datetime


class BiometricLogCreate(BaseModel):
    """A reading the user types in. Device readings are written by the
    wearable sync on the server (#10), so `source` can only be "manual"."""

    model_config = ConfigDict(extra="forbid")

    heart_rate: int | None = Field(default=None, ge=20, le=250)
    sleep_hours: float | None = Field(default=None, ge=0, le=24)
    steps: int | None = Field(default=None, ge=0, le=200_000)
    stress_level: int | None = Field(default=None, ge=1, le=10)
    hrv: int | None = Field(default=None, ge=0, le=500)
    blood_oxygen: float | None = Field(default=None, ge=50, le=100)
    notes: str | None = Field(default=None, max_length=2000)
    source: Literal["manual"] = "manual"
    logged_at: datetime | None = None

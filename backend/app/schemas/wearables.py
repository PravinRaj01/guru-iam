"""Bodies for /biometric-logs. Field names match the table columns, as the
Supabase queries returned them; numeric columns come back as numbers."""

import uuid
from datetime import date, datetime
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


class HealthConnectionRead(BaseModel):
    """The user's Google Health link, without tokens. `available` is false
    while the server has no Google OAuth client set up."""

    available: bool
    connected: bool
    status: Literal["active", "needs_reconnect"] | None = None
    granted_scopes: list[str] = []
    readings: list[str] = []  # what a sync can read with the granted scopes
    connected_at: datetime | None = None
    last_synced_at: datetime | None = None
    # When the user agreed that the shared AI models may receive these readings
    # (#106). Null: they reach the AI only through the user's own model.
    ai_consent_at: datetime | None = None
    # Whether the AI can use the readings right now: consent, or an own model.
    ai_uses_readings: bool = False


class GoogleAuthorize(BaseModel):
    """`ai_consent`: the user agreed that the shared AI models may receive their
    readings. Without it, connecting needs the user's own model (#106)."""

    model_config = ConfigDict(extra="forbid")

    ai_consent: bool = False


class GoogleAuthorizeRead(BaseModel):
    url: str


class AiConsentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    consent: bool


class GoogleCallback(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(min_length=1, max_length=2048)
    state: str = Field(min_length=1, max_length=2048)


class SyncRead(BaseModel):
    """One sync: the local day it covered, the row it wrote (none when Google
    had nothing for that day), and readings it couldn't fetch."""

    day: date
    reading: BiometricLogRead | None
    skipped: list[str]
    last_synced_at: datetime

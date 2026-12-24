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
    """A reading the user types in. Device readings come through the
    wearable sync (#10) or the phone routes (#249), so `source` can only be
    "manual" here."""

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


PhonePlatform = Literal["health_connect", "healthkit"]


class PhoneHealthRead(BaseModel):
    """The member's Health Connect or HealthKit link on the server. The phone
    itself knows whether the permissions are still granted."""

    connected: bool
    connected_at: datetime | None = None
    last_synced_at: datetime | None = None
    # When the member agreed that the shared AI models may receive these
    # readings (#106). Null: they reach the AI only through the member's own model.
    ai_consent_at: datetime | None = None
    ai_uses_readings: bool = False


class PhoneConnect(BaseModel):
    """Connects, or changes the AI choice of a link that exists. A new link
    needs `ai_consent` or the member's own model, as Google Health does."""

    model_config = ConfigDict(extra="forbid")

    ai_consent: bool = False


class PhoneDay(BaseModel):
    """One day's summary as the phone read it. `day` is the member's local
    day; a reading the phone had nothing for stays out."""

    model_config = ConfigDict(extra="forbid")

    day: date
    heart_rate: int | None = Field(default=None, ge=20, le=250)
    hrv: int | None = Field(default=None, ge=0, le=500)
    steps: int | None = Field(default=None, ge=0, le=200_000)
    sleep_hours: float | None = Field(default=None, ge=0, le=24)


class PhoneDays(BaseModel):
    model_config = ConfigDict(extra="forbid")

    days: list[PhoneDay] = Field(min_length=1, max_length=14)


class PhoneSyncRead(BaseModel):
    """The rows the sync wrote or updated, one per day that had readings."""

    saved: list[BiometricLogRead]
    last_synced_at: datetime


class SyncRead(BaseModel):
    """One sync: the local day it covered, the row it wrote (none when Google
    had nothing for that day), and readings it couldn't fetch."""

    day: date
    reading: BiometricLogRead | None
    skipped: list[str]
    last_synced_at: datetime

"""Bodies for /journal-entries. Field names match the table columns, as the
Supabase queries returned them."""

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

TITLE_MAX = 200
CONTENT_MAX = 20_000


class JournalEntryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    title: str | None
    content: str
    created_at: datetime
    updated_at: datetime
    sentiment: dict[str, Any] | None


class JournalEntryCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, max_length=TITLE_MAX)
    content: str = Field(min_length=1, max_length=CONTENT_MAX)


class JournalEntryUpdate(BaseModel):
    """Only the fields sent are changed (PATCH). `sentiment` isn't here: the
    sentiment analysis writes it on the server (#8)."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, max_length=TITLE_MAX)
    content: str | None = Field(default=None, min_length=1, max_length=CONTENT_MAX)


# Columns that refuse an explicit null in a PATCH.
JOURNAL_REQUIRED_FIELDS = {"content"}

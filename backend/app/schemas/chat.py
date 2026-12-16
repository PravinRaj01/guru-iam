"""Bodies for /conversations and their messages. Field names match the table
columns, as the Supabase queries returned them (`metadata` included)."""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

TITLE_MAX = 200
CONTENT_MAX = 20_000


class ConversationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    title: str
    created_at: datetime
    updated_at: datetime


class ConversationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(default="New Conversation", min_length=1, max_length=TITLE_MAX)


class ConversationUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=TITLE_MAX)


class ChatMessageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: uuid.UUID
    user_id: uuid.UUID
    conversation_id: uuid.UUID | None
    role: str
    content: str
    # The ORM attribute is `metadata_` (`metadata` is taken on models).
    metadata: dict[str, Any] | None = Field(validation_alias="metadata_")
    created_at: datetime


class ChatMessageCreate(BaseModel):
    """`assistant` is allowed because the page still stores the AI's reply;
    once the chat runs on the server (#8) the server stores it and only
    `user` stays."""

    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=CONTENT_MAX)
    metadata: dict[str, Any] | None = None

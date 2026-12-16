"""AI chat history: conversations and their messages (Part 3, #5).

Storage only; the coach (`POST /ai/chat`, routers/coach.py) saves its own turns,
so this route takes only the user's. Every route works on the
signed-in user's own conversations: another user's conversation answers 404,
as if it didn't exist.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import delete, func, select

from app.api.deps import CurrentUser, DbSession
from app.models.chat import ChatMessage, Conversation
from app.schemas.chat import (
    ChatMessageCreate,
    ChatMessageRead,
    ConversationCreate,
    ConversationRead,
    ConversationUpdate,
)

router = APIRouter(tags=["chat"])

_NOT_FOUND = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found")


async def _own_conversation(
    db: DbSession, user: CurrentUser, conversation_id: uuid.UUID
) -> Conversation:
    conversation = await db.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id, Conversation.user_id == user.id
        )
    )
    if conversation is None:
        raise _NOT_FOUND
    return conversation


@router.get("/conversations", response_model=list[ConversationRead])
async def list_conversations(
    current_user: CurrentUser,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=1000)] = 1000,
) -> list[Conversation]:
    """Most recently active first."""
    query = (
        select(Conversation)
        .where(Conversation.user_id == current_user.id)
        .order_by(Conversation.updated_at.desc(), Conversation.id)
        .limit(limit)
    )
    return list(await db.scalars(query))


@router.post("/conversations", response_model=ConversationRead, status_code=status.HTTP_201_CREATED)
async def create_conversation(
    payload: ConversationCreate, current_user: CurrentUser, db: DbSession
) -> Conversation:
    conversation = Conversation(user_id=current_user.id, title=payload.title)
    db.add(conversation)
    await db.commit()
    await db.refresh(conversation)
    return conversation


@router.get("/conversations/{conversation_id}", response_model=ConversationRead)
async def get_conversation(
    conversation_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> Conversation:
    return await _own_conversation(db, current_user, conversation_id)


@router.patch("/conversations/{conversation_id}", response_model=ConversationRead)
async def rename_conversation(
    conversation_id: uuid.UUID,
    payload: ConversationUpdate,
    current_user: CurrentUser,
    db: DbSession,
) -> Conversation:
    conversation = await _own_conversation(db, current_user, conversation_id)
    conversation.title = payload.title
    await db.commit()
    await db.refresh(conversation)
    return conversation


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(
    conversation_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> Response:
    """Its messages go with it (ON DELETE CASCADE)."""
    conversation = await _own_conversation(db, current_user, conversation_id)
    await db.delete(conversation)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/conversations/{conversation_id}/messages", response_model=list[ChatMessageRead])
async def list_messages(
    conversation_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> list[ChatMessage]:
    """Oldest first."""
    await _own_conversation(db, current_user, conversation_id)
    query = (
        select(ChatMessage)
        .where(ChatMessage.conversation_id == conversation_id)
        .order_by(ChatMessage.created_at, ChatMessage.id)
    )
    return list(await db.scalars(query))


@router.post(
    "/conversations/{conversation_id}/messages",
    response_model=ChatMessageRead,
    status_code=status.HTTP_201_CREATED,
)
async def add_message(
    conversation_id: uuid.UUID,
    payload: ChatMessageCreate,
    current_user: CurrentUser,
    db: DbSession,
) -> ChatMessage:
    """Also moves the conversation to the top of the list."""
    conversation = await _own_conversation(db, current_user, conversation_id)
    message = ChatMessage(
        user_id=current_user.id,
        conversation_id=conversation_id,
        role=payload.role,
        content=payload.content,
        metadata_={},
    )
    db.add(message)
    conversation.updated_at = func.now()
    await db.commit()
    await db.refresh(message)
    return message


@router.delete("/conversations/{conversation_id}/messages", status_code=status.HTTP_204_NO_CONTENT)
async def clear_messages(
    conversation_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> Response:
    await _own_conversation(db, current_user, conversation_id)
    await db.execute(delete(ChatMessage).where(ChatMessage.conversation_id == conversation_id))
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)

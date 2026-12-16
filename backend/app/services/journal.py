"""Journal writes, shared by the API routes and the AI coach's tools
(AI_PLAN.md §6.3): an entry written from either can earn a journal
achievement.

Nothing here commits: the caller's transaction does. Lookups take the
signed-in user's id and return None for another user's entry, which the
routes answer with 404.
"""

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.journal import JournalEntry
from app.schemas.journal import JournalEntryCreate
from app.services.achievements import award_earned


async def own_entry(
    db: AsyncSession, user_id: uuid.UUID, entry_id: uuid.UUID
) -> JournalEntry | None:
    return await db.scalar(
        select(JournalEntry).where(JournalEntry.id == entry_id, JournalEntry.user_id == user_id)
    )


async def create_journal_entry(
    db: AsyncSession, user_id: uuid.UUID, data: JournalEntryCreate
) -> JournalEntry:
    entry = JournalEntry(user_id=user_id, **data.model_dump())
    db.add(entry)
    await award_earned(db, user_id)
    return entry


async def update_journal_entry(
    db: AsyncSession, entry: JournalEntry, changes: dict[str, Any]
) -> JournalEntry:
    """Applies `changes`, already validated by JournalEntryUpdate."""
    for field, value in changes.items():
        setattr(entry, field, value)
    return entry


async def delete_journal_entry(db: AsyncSession, entry: JournalEntry) -> None:
    await db.delete(entry)

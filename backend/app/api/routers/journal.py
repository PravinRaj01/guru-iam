"""Journal entries (Part 3, #5).

Every route works on the signed-in user's own entries; another user's entry
answers 404, as if it didn't exist. Writing an entry can earn a journal
achievement, awarded in the same transaction.
"""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import select

from app.api.deps import CurrentUser, DbSession
from app.models.journal import JournalEntry
from app.schemas.journal import (
    JOURNAL_REQUIRED_FIELDS,
    JournalEntryCreate,
    JournalEntryRead,
    JournalEntryUpdate,
)
from app.services.achievements import award_earned

router = APIRouter(tags=["journal"])

_NOT_FOUND = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Journal entry not found")


async def _own_entry(db: DbSession, user: CurrentUser, entry_id: uuid.UUID) -> JournalEntry:
    entry = await db.scalar(
        select(JournalEntry).where(JournalEntry.id == entry_id, JournalEntry.user_id == user.id)
    )
    if entry is None:
        raise _NOT_FOUND
    return entry


@router.get("/journal-entries", response_model=list[JournalEntryRead])
async def list_journal_entries(
    current_user: CurrentUser,
    db: DbSession,
    since: datetime | None = None,
    until: datetime | None = None,
    order: Literal["asc", "desc"] = "desc",
    limit: Annotated[int, Query(ge=1, le=1000)] = 1000,
) -> list[JournalEntry]:
    """Newest first by default. `since` and `until` are inclusive."""
    query = select(JournalEntry).where(JournalEntry.user_id == current_user.id)
    if since is not None:
        query = query.where(JournalEntry.created_at >= since)
    if until is not None:
        query = query.where(JournalEntry.created_at <= until)
    created = JournalEntry.created_at
    sort = (created.asc(), JournalEntry.id) if order == "asc" else (created.desc(), JournalEntry.id)
    return list(await db.scalars(query.order_by(*sort).limit(limit)))


@router.post(
    "/journal-entries", response_model=JournalEntryRead, status_code=status.HTTP_201_CREATED
)
async def create_journal_entry(
    payload: JournalEntryCreate, current_user: CurrentUser, db: DbSession
) -> JournalEntry:
    entry = JournalEntry(user_id=current_user.id, **payload.model_dump())
    db.add(entry)
    await award_earned(db, current_user.id)
    await db.commit()
    await db.refresh(entry)
    return entry


@router.patch("/journal-entries/{entry_id}", response_model=JournalEntryRead)
async def update_journal_entry(
    entry_id: uuid.UUID, payload: JournalEntryUpdate, current_user: CurrentUser, db: DbSession
) -> JournalEntry:
    changes = payload.model_dump(exclude_unset=True)
    refused = [k for k, v in changes.items() if v is None and k in JOURNAL_REQUIRED_FIELDS]
    if refused:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"These fields can't be empty: {', '.join(sorted(refused))}",
        )

    entry = await _own_entry(db, current_user, entry_id)
    for field, value in changes.items():
        setattr(entry, field, value)
    await db.commit()
    await db.refresh(entry)
    return entry


@router.delete("/journal-entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_journal_entry(
    entry_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> Response:
    entry = await _own_entry(db, current_user, entry_id)
    await db.delete(entry)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)

"""The in-app notification list behind the top-bar bell (#143). The rows are
written by the scheduled jobs; here a member reads theirs, marks them read or
unread, and removes them. Every query is limited to `current_user.id`."""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import delete, func, select, update

from app.api.deps import CurrentUser, DbSession
from app.models.notifications import Notification
from app.schemas.notifications import (
    MarkRead,
    MarkUnread,
    NotificationList,
    NotificationRead,
    Unread,
)

router = APIRouter(prefix="/notifications", tags=["notifications"])


async def _unread(db: DbSession, user_id) -> int:
    count = await db.scalar(
        select(func.count())
        .select_from(Notification)
        .where(Notification.user_id == user_id, Notification.read_at.is_(None))
    )
    return count or 0


@router.get("", response_model=NotificationList)
async def list_notifications(
    current_user: CurrentUser,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> NotificationList:
    """Newest first, with the unread count across all of them."""
    rows = await db.scalars(
        select(Notification)
        .where(Notification.user_id == current_user.id)
        .order_by(Notification.created_at.desc())
        .limit(limit)
    )
    return NotificationList(
        items=[NotificationRead.model_validate(n) for n in rows],
        unread=await _unread(db, current_user.id),
    )


@router.post("/read", response_model=Unread)
async def mark_read(body: MarkRead, current_user: CurrentUser, db: DbSession) -> Unread:
    """Marks the given ones read, or all of them. Someone else's ids, or ones
    already read, are left alone. Returns what's still unread."""
    query = update(Notification).where(
        Notification.user_id == current_user.id, Notification.read_at.is_(None)
    )
    if body.ids is not None:
        query = query.where(Notification.id.in_(body.ids))
    await db.execute(query.values(read_at=datetime.now(UTC)))
    await db.commit()
    return Unread(unread=await _unread(db, current_user.id))


@router.post("/unread", response_model=Unread)
async def mark_unread(body: MarkUnread, current_user: CurrentUser, db: DbSession) -> Unread:
    """Puts the given ones back to unread, to come back to later."""
    await db.execute(
        update(Notification)
        .where(Notification.user_id == current_user.id, Notification.id.in_(body.ids))
        .values(read_at=None)
    )
    await db.commit()
    return Unread(unread=await _unread(db, current_user.id))


@router.delete("/{notification_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove(notification_id: uuid.UUID, current_user: CurrentUser, db: DbSession) -> None:
    """Removes one. Someone else's is a 404, as if it weren't there."""
    removed = await db.execute(
        delete(Notification).where(
            Notification.id == notification_id, Notification.user_id == current_user.id
        )
    )
    if removed.rowcount == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Notification not found")
    await db.commit()


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def clear(current_user: CurrentUser, db: DbSession) -> None:
    """Removes all of the member's notifications. The delivery log stays, so
    a cleared reminder isn't sent again."""
    await db.execute(delete(Notification).where(Notification.user_id == current_user.id))
    await db.commit()

"""Biometric readings (Part 3, #5).

Users list and add only their own readings. Readings from a device are
written by the wearable sync (#10), not through these routes.
"""

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Query, status
from sqlalchemy import select

from app.api.deps import CurrentUser, DbSession
from app.models.wearables import BiometricLog
from app.schemas.wearables import BiometricLogCreate, BiometricLogRead

router = APIRouter(tags=["wearables"])


@router.get("/biometric-logs", response_model=list[BiometricLogRead])
async def list_biometric_logs(
    current_user: CurrentUser,
    db: DbSession,
    since: datetime | None = None,
    until: datetime | None = None,
    order: Literal["asc", "desc"] = "desc",
    limit: Annotated[int, Query(ge=1, le=1000)] = 1000,
) -> list[BiometricLog]:
    """Most recent reading first by default, by `logged_at`. `since` and
    `until` are inclusive."""
    query = select(BiometricLog).where(BiometricLog.user_id == current_user.id)
    if since is not None:
        query = query.where(BiometricLog.logged_at >= since)
    if until is not None:
        query = query.where(BiometricLog.logged_at <= until)
    logged = BiometricLog.logged_at
    sort = logged.asc() if order == "asc" else logged.desc().nulls_last()
    return list(await db.scalars(query.order_by(sort, BiometricLog.id).limit(limit)))


@router.post(
    "/biometric-logs", response_model=BiometricLogRead, status_code=status.HTTP_201_CREATED
)
async def create_biometric_log(
    payload: BiometricLogCreate, current_user: CurrentUser, db: DbSession
) -> BiometricLog:
    log = BiometricLog(user_id=current_user.id, **payload.model_dump(exclude_none=True))
    db.add(log)
    await db.commit()
    await db.refresh(log)
    return log

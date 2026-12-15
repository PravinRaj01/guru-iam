"""Recovery tracking: check-ins, relapses and coping activities (Part 3, #5).

Each list returns only the signed-in user's rows and each create writes
`current_user.id`, never an id from the body, which is what RLS enforced.

Triggers, reflections and motivations have no routes: only the AI agent
writes them, and its port (#8) does that on the server.
"""

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Query, status
from sqlalchemy import select

from app.api.deps import CurrentUser, DbSession
from app.models.recovery import CheckIn, CopingActivity, Relapse
from app.schemas.recovery import (
    CheckInCreate,
    CheckInRead,
    CopingActivityRead,
    RelapseCreate,
    RelapseRead,
)
from app.services.achievements import award_earned

router = APIRouter(tags=["recovery"])

Order = Literal["asc", "desc"]
Limit = Annotated[int, Query(ge=1, le=1000)]


@router.get("/check-ins", response_model=list[CheckInRead])
async def list_check_ins(
    current_user: CurrentUser,
    db: DbSession,
    since: datetime | None = None,
    until: datetime | None = None,
    order: Order = "desc",
    limit: Limit = 1000,
) -> list[CheckIn]:
    """Newest first by default. `since` and `until` are inclusive."""
    query = select(CheckIn).where(CheckIn.user_id == current_user.id)
    if since is not None:
        query = query.where(CheckIn.created_at >= since)
    if until is not None:
        query = query.where(CheckIn.created_at <= until)
    sort = CheckIn.created_at.asc() if order == "asc" else CheckIn.created_at.desc()
    return list(await db.scalars(query.order_by(sort).limit(limit)))


@router.post("/check-ins", response_model=CheckInRead, status_code=status.HTTP_201_CREATED)
async def create_check_in(
    payload: CheckInCreate, current_user: CurrentUser, db: DbSession
) -> CheckIn:
    check_in = CheckIn(user_id=current_user.id, **payload.model_dump())
    db.add(check_in)
    await award_earned(db, current_user.id)
    await db.commit()
    await db.refresh(check_in)
    return check_in


@router.get("/relapses", response_model=list[RelapseRead])
async def list_relapses(
    current_user: CurrentUser,
    db: DbSession,
    order: Order = "desc",
    limit: Limit = 1000,
) -> list[Relapse]:
    """Most recent relapse first by default."""
    sort = Relapse.relapse_date.asc() if order == "asc" else Relapse.relapse_date.desc()
    query = select(Relapse).where(Relapse.user_id == current_user.id)
    return list(await db.scalars(query.order_by(sort).limit(limit)))


@router.post("/relapses", response_model=RelapseRead, status_code=status.HTTP_201_CREATED)
async def create_relapse(
    payload: RelapseCreate, current_user: CurrentUser, db: DbSession
) -> Relapse:
    values = payload.model_dump(exclude_none=True)
    relapse = Relapse(user_id=current_user.id, **values)
    db.add(relapse)
    await db.commit()
    await db.refresh(relapse)
    return relapse


@router.get("/coping-activities", response_model=list[CopingActivityRead])
async def list_coping_activities(
    current_user: CurrentUser,
    db: DbSession,
    limit: Limit = 1000,
) -> list[CopingActivity]:
    """Most used first."""
    query = (
        select(CopingActivity)
        .where(CopingActivity.user_id == current_user.id)
        .order_by(CopingActivity.times_used.desc().nulls_last(), CopingActivity.created_at.desc())
        .limit(limit)
    )
    return list(await db.scalars(query))

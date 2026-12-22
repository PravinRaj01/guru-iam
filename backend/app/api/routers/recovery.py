"""Recovery tracking: check-ins, relapses, coping activities (Part 3, #5) and
finished coping exercises (#148).

Each list returns only the signed-in user's rows and each create writes
`current_user.id`, never an id from the body, which is what RLS enforced.

Triggers, reflections and motivations have no routes: only the AI agent
writes them, and its port (#8) does that on the server.
"""

from dataclasses import asdict
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Query, status
from sqlalchemy import select

from app.api.deps import CurrentUser, DbSession
from app.models.profile import Profile
from app.models.recovery import CheckIn, CopingActivity, CopingUse, Relapse
from app.schemas.recovery import (
    CheckInCreate,
    CheckInCreated,
    CheckInRead,
    CopingActivityRead,
    CopingUseCreate,
    CopingUseRead,
    RelapseCreate,
    RelapseRead,
)
from app.services import recovery as recovery_service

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


@router.post("/check-ins", response_model=CheckInCreated, status_code=status.HTTP_201_CREATED)
async def create_check_in(
    payload: CheckInCreate, current_user: CurrentUser, db: DbSession
) -> CheckInCreated:
    """Saves the check-in and returns it with what it earned: the XP and the
    streak are worked out here, never by the browser (#35)."""
    result = await recovery_service.create_check_in(db, current_user.id, payload)
    await db.commit()
    await db.refresh(result.check_in)
    return CheckInCreated(
        **CheckInRead.model_validate(result.check_in).model_dump(),
        **asdict(result.reward),
    )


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
    """Saves the relapse and starts the sober count again from it, in one
    transaction (#13): the app used to make a second call for the date, and
    a failure there left the old count running. A relapse logged for an
    earlier day never moves the start back. The check-in streak stays: it
    counts showing up, not days sober."""
    values = payload.model_dump(exclude_none=True)
    when = values.get("relapse_date") or datetime.now(UTC)
    if when.tzinfo is None:
        # A date sent without an offset is read as UTC; comparing a naive
        # date with the stored start would raise.
        when = when.replace(tzinfo=UTC)
    values["relapse_date"] = when
    relapse = Relapse(user_id=current_user.id, **values)
    db.add(relapse)
    profile = await db.get(Profile, current_user.id)
    if profile is not None and (
        profile.sobriety_start_date is None or when > profile.sobriety_start_date
    ):
        profile.sobriety_start_date = when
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


@router.post("/coping-uses", response_model=CopingUseRead, status_code=status.HTTP_201_CREATED)
async def record_coping_use(
    payload: CopingUseCreate, current_user: CurrentUser, db: DbSession
) -> CopingUse:
    """A finished breathing exercise, meditation or strategy."""
    use = CopingUse(user_id=current_user.id, tool=payload.tool, name=payload.name)
    db.add(use)
    await db.commit()
    await db.refresh(use)
    return use


@router.get("/coping-uses", response_model=list[CopingUseRead])
async def list_coping_uses(
    current_user: CurrentUser,
    db: DbSession,
    since: datetime | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[CopingUse]:
    """Newest first. The app asks from local midnight to know what's done today."""
    query = select(CopingUse).where(CopingUse.user_id == current_user.id)
    if since is not None:
        query = query.where(CopingUse.created_at >= since)
    query = query.order_by(CopingUse.created_at.desc()).limit(limit)
    return list(await db.scalars(query))

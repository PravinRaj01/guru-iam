"""Goals, daily goal completions and achievements (Part 3, #5).

Goals and completions are the signed-in user's own: another user's goal
answers 404, as if it didn't exist. Achievements are a shared catalogue;
earning them happens on the server (app/services/achievements.py).
"""

import uuid
from datetime import date

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentUser, DbSession
from app.models.goals import Achievement, Goal, GoalCompletion, UserAchievement
from app.schemas.goals import (
    GOAL_REQUIRED_FIELDS,
    AchievementProgress,
    AchievementRead,
    GoalCompletionCreate,
    GoalCompletionRead,
    GoalCreate,
    GoalRead,
    GoalUpdate,
)
from app.services import goals as goal_service
from app.services.achievements import award_earned, stats_for

router = APIRouter(tags=["goals"])

_GOAL_NOT_FOUND = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Goal not found")


async def _own_goal(db: DbSession, user: CurrentUser, goal_id: uuid.UUID) -> Goal:
    goal = await goal_service.own_goal(db, user.id, goal_id)
    if goal is None:
        raise _GOAL_NOT_FOUND
    return goal


@router.get("/goals", response_model=list[GoalRead])
async def list_goals(current_user: CurrentUser, db: DbSession) -> list[Goal]:
    """Newest first."""
    query = (
        select(Goal)
        .where(Goal.user_id == current_user.id)
        .order_by(Goal.created_at.desc(), Goal.id)
    )
    return list(await db.scalars(query))


@router.post("/goals", response_model=GoalRead, status_code=status.HTTP_201_CREATED)
async def create_goal(payload: GoalCreate, current_user: CurrentUser, db: DbSession) -> Goal:
    goal = await goal_service.create_goal(db, current_user.id, payload)
    await db.commit()
    await db.refresh(goal)
    return goal


@router.patch("/goals/{goal_id}", response_model=GoalRead)
async def update_goal(
    goal_id: uuid.UUID, payload: GoalUpdate, current_user: CurrentUser, db: DbSession
) -> Goal:
    changes = payload.model_dump(exclude_unset=True)
    refused = [k for k, v in changes.items() if v is None and k in GOAL_REQUIRED_FIELDS]
    if refused:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"These fields can't be empty: {', '.join(sorted(refused))}",
        )

    goal = await _own_goal(db, current_user, goal_id)
    await goal_service.update_goal(db, goal, changes)
    await db.commit()
    await db.refresh(goal)
    return goal


@router.delete("/goals/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_goal(goal_id: uuid.UUID, current_user: CurrentUser, db: DbSession) -> Response:
    goal = await _own_goal(db, current_user, goal_id)
    await goal_service.delete_goal(db, goal)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/goal-completions", response_model=list[GoalCompletionRead])
async def list_goal_completions(current_user: CurrentUser, db: DbSession) -> list[GoalCompletion]:
    query = (
        select(GoalCompletion)
        .join(Goal, Goal.id == GoalCompletion.goal_id)
        .where(Goal.user_id == current_user.id)
        .order_by(GoalCompletion.completion_date)
    )
    return list(await db.scalars(query))


@router.post(
    "/goals/{goal_id}/completions",
    response_model=GoalCompletionRead,
    status_code=status.HTTP_201_CREATED,
)
async def complete_goal_day(
    goal_id: uuid.UUID, payload: GoalCompletionCreate, current_user: CurrentUser, db: DbSession
) -> GoalCompletion:
    await _own_goal(db, current_user, goal_id)
    completion = GoalCompletion(
        goal_id=goal_id, user_id=current_user.id, completion_date=payload.completion_date
    )
    db.add(completion)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="That day is already marked done"
        ) from exc
    await db.refresh(completion)
    return completion


@router.delete(
    "/goals/{goal_id}/completions/{completion_date}", status_code=status.HTTP_204_NO_CONTENT
)
async def undo_goal_day(
    goal_id: uuid.UUID, completion_date: date, current_user: CurrentUser, db: DbSession
) -> Response:
    await _own_goal(db, current_user, goal_id)
    await db.execute(
        delete(GoalCompletion).where(
            GoalCompletion.goal_id == goal_id, GoalCompletion.completion_date == completion_date
        )
    )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/achievements", response_model=list[AchievementRead])
async def list_achievements(current_user: CurrentUser, db: DbSession) -> list[AchievementRead]:
    """The whole catalogue, lowest reward first, with `earned_at` filled in
    for the ones the user has earned."""
    earned = dict(
        (
            await db.execute(
                select(UserAchievement.achievement_id, UserAchievement.earned_at).where(
                    UserAchievement.user_id == current_user.id
                )
            )
        ).all()
    )
    catalogue = await db.scalars(
        select(Achievement).order_by(Achievement.xp_reward, Achievement.id)
    )
    return [
        AchievementRead.model_validate(a).model_copy(update={"earned_at": earned.get(a.id)})
        for a in catalogue
    ]


@router.get("/achievements/progress", response_model=AchievementProgress)
async def achievement_progress(current_user: CurrentUser, db: DbSession) -> AchievementProgress:
    """The signed-in user's totals for each rule, so the page can show how far
    they are from what isn't earned yet. Reads only their own rows."""
    return AchievementProgress(**await stats_for(db, current_user.id))


@router.post("/achievements/evaluate", response_model=list[uuid.UUID])
async def evaluate_achievements(current_user: CurrentUser, db: DbSession) -> list[uuid.UUID]:
    """Awards anything earned without a triggering write (days sober grows by
    itself). Returns the ids awarded just now."""
    new_ids = await award_earned(db, current_user.id)
    await db.commit()
    return new_ids

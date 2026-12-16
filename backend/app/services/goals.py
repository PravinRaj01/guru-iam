"""Goal writes, shared by the API routes and the AI coach's tools (AI_PLAN.md
§6.3): completing a goal awards achievements the same way from either.

Nothing here commits: the caller's transaction does. Lookups take the
signed-in user's id and return None for another user's goal, which the
routes answer with 404.
"""

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.goals import Goal
from app.schemas.goals import GoalCreate
from app.services.achievements import award_earned


async def own_goal(db: AsyncSession, user_id: uuid.UUID, goal_id: uuid.UUID) -> Goal | None:
    return await db.scalar(select(Goal).where(Goal.id == goal_id, Goal.user_id == user_id))


async def create_goal(db: AsyncSession, user_id: uuid.UUID, data: GoalCreate) -> Goal:
    goal = Goal(user_id=user_id, **data.model_dump(exclude_none=True))
    db.add(goal)
    return goal


async def update_goal(db: AsyncSession, goal: Goal, changes: dict[str, Any]) -> Goal:
    """Applies `changes` (already validated by GoalUpdate). Marking the goal
    completed awards any achievement it earns."""
    for field, value in changes.items():
        setattr(goal, field, value)
    if changes.get("completed"):
        await award_earned(db, goal.user_id)
    return goal


async def complete_goal(db: AsyncSession, goal: Goal) -> Goal:
    return await update_goal(db, goal, {"completed": True, "progress": 100})


async def delete_goal(db: AsyncSession, goal: Goal) -> None:
    """Its daily completions go with it (ON DELETE CASCADE)."""
    await db.delete(goal)

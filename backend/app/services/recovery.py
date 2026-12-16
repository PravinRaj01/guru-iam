"""Writes for check-ins and coping activities, shared by the API routes and
the AI coach's tools (AI_PLAN.md §6.3), so both give the same achievements.

Nothing here commits: the caller's transaction does, together with whatever
else the request writes. `user_id` always comes from the signed-in user.
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.profile import Profile
from app.models.recovery import CheckIn, CopingActivity
from app.schemas.recovery import CheckInCreate
from app.services.achievements import award_earned


async def create_check_in(db: AsyncSession, user_id: uuid.UUID, data: CheckInCreate) -> CheckIn:
    """Adds the check-in, stamps `profiles.last_check_in` and awards any
    achievement it earns. Streak and XP are still worked out by the check-in
    page (#35)."""
    check_in = CheckIn(user_id=user_id, **data.model_dump())
    db.add(check_in)
    profile = await db.get(Profile, user_id)
    if profile is not None:
        profile.last_check_in = datetime.now(UTC)
    await award_earned(db, user_id)
    return check_in


async def log_coping_activity(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    activity_name: str,
    category: str,
    helpful: bool = True,
) -> CopingActivity:
    """Counts one more use of an activity the user has logged before (matched
    by name, ignoring case), or adds it with one use."""
    existing = await db.scalar(
        select(CopingActivity)
        .where(
            CopingActivity.user_id == user_id,
            func.lower(CopingActivity.activity_name) == activity_name.lower(),
        )
        .order_by(CopingActivity.created_at)
        .limit(1)
    )
    if existing is not None:
        existing.times_used = (existing.times_used or 0) + 1
        existing.helpful = helpful
        return existing
    activity = CopingActivity(
        user_id=user_id,
        activity_name=activity_name,
        category=category,
        helpful=helpful,
        times_used=1,
    )
    db.add(activity)
    return activity

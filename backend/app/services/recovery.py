"""Writes for check-ins and coping activities, shared by the API routes and
the AI coach's tools (AI_PLAN.md §6.3), so both give the same achievements.

Nothing here commits: the caller's transaction does, together with whatever
else the request writes. `user_id` always comes from the signed-in user.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, tzinfo
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.profile import Profile
from app.models.recovery import CheckIn, CopingActivity
from app.schemas.recovery import CheckInCreate
from app.services.achievements import award_earned
from app.services.levels import add_xp

# XP for a check-in: a base amount plus 10 per streak day, the bonus capped
# at 100. The same numbers the check-in page used before #35.
CHECK_IN_XP = 50
STREAK_XP_PER_DAY = 10
STREAK_XP_CAP = 100


@dataclass(frozen=True)
class CheckInReward:
    xp_awarded: int
    streak_bonus: int
    current_streak: int
    longest_streak: int


@dataclass(frozen=True)
class CheckInResult:
    check_in: CheckIn
    reward: CheckInReward


def user_zone(preferences: Any) -> tzinfo:
    """The time zone from Settings → Notifications, or UTC. The same reading
    as the notification jobs, which can't be imported here without a cycle."""
    name = preferences.get("timezone") if isinstance(preferences, dict) else None
    try:
        return ZoneInfo(str(name).strip()) if name else UTC
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return UTC


def next_streak(current: int, last_check_in: datetime | None, now: datetime, zone: tzinfo) -> int:
    """The streak after a check-in at `now`, counted in the user's calendar
    days: the next day adds one, the same day keeps it, a missed day starts
    again at 1."""
    if last_check_in is None:
        return 1
    gap = (now.astimezone(zone).date() - last_check_in.astimezone(zone).date()).days
    if gap <= 0:  # same day (or a clock that went backwards)
        return max(current, 1)
    return current + 1 if gap == 1 else 1


def streak_bonus(streak: int) -> int:
    return min(streak * STREAK_XP_PER_DAY, STREAK_XP_CAP)


async def create_check_in(
    db: AsyncSession, user_id: uuid.UUID, data: CheckInCreate, now: datetime | None = None
) -> CheckInResult:
    """Adds the check-in, updates the streak, XP and `last_check_in` on the
    profile, and awards any achievement that earns. All in the caller's
    transaction, so a failed check-in awards nothing."""
    now = now or datetime.now(UTC)
    check_in = CheckIn(user_id=user_id, **data.model_dump())
    db.add(check_in)
    profile = await db.get(Profile, user_id, with_for_update=True)
    if profile is None:  # every user gets a profile at signup
        raise LookupError(f"no profile for user {user_id}")
    zone = user_zone(profile.notification_preferences)
    streak = next_streak(profile.current_streak or 0, profile.last_check_in, now, zone)
    bonus = streak_bonus(streak)
    reward = CheckInReward(
        xp_awarded=CHECK_IN_XP + bonus,
        streak_bonus=bonus,
        current_streak=streak,
        longest_streak=max(profile.longest_streak or 0, streak),
    )
    profile.current_streak = reward.current_streak
    profile.longest_streak = reward.longest_streak
    add_xp(profile, reward.xp_awarded)
    profile.last_check_in = now
    await award_earned(db, user_id)  # after the streak, so streak achievements count it
    return CheckInResult(check_in=check_in, reward=reward)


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

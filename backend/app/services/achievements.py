"""Awards achievements on the server (Part 3, #5).

Before, the browser inserted `user_achievements` itself, and only for streak
achievements, so any signed-in user could award themselves anything. Now
`award_earned` runs inside the transaction of whatever write could earn one
(a check-in, a completed goal, a profile streak or start date change) and
inserts every catalogue entry whose requirements the user meets.

Each catalogue row's `requirements` holds one rule:
`check_ins`, `completed_goals`, `journal_entries`, `days_sober` or `streak`,
all "at least N". Rows with any other rule are skipped. Awards are kept once
earned, even if the entry that earned one is deleted: each is earned once, so
writing and deleting can't farm XP. Earning one adds its `xp_reward` to the
profile in the same transaction (#173); before, the reward was shown but
never paid, in the Supabase app too.
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.goals import Achievement, Goal, UserAchievement
from app.models.journal import JournalEntry
from app.models.profile import Profile
from app.models.recovery import CheckIn
from app.services.levels import add_xp


async def stats_for(db: AsyncSession, user_id: uuid.UUID) -> dict[str, int]:
    """The user's totals for each rule, also shown on the Achievements page
    as progress towards what isn't earned yet (#128)."""

    async def count(model, *conditions) -> int:  # noqa: ANN001
        query = select(func.count()).select_from(model).where(model.user_id == user_id, *conditions)
        return (await db.scalar(query)) or 0

    profile = await db.get(Profile, user_id)
    days_sober = streak = 0
    if profile is not None:
        days_sober = (datetime.now(UTC) - profile.sobriety_start_date).days
        streak = max(profile.current_streak or 0, profile.longest_streak or 0)

    return {
        "check_ins": await count(CheckIn),
        "completed_goals": await count(Goal, Goal.completed.is_(True)),
        "journal_entries": await count(JournalEntry),
        "days_sober": days_sober,
        "streak": streak,
    }


def _meets(requirements: dict, stats: dict[str, int]) -> bool:
    rules = {k: v for k, v in requirements.items() if k in stats}
    if not rules or len(rules) != len(requirements):
        return False
    return all(isinstance(v, int) and stats[k] >= v for k, v in rules.items())


async def award_earned(db: AsyncSession, user_id: uuid.UUID) -> list[uuid.UUID]:
    """Inserts newly earned achievements, adds their XP to the profile and
    returns their ids. Doesn't commit: the caller's transaction does,
    together with its own write."""
    await db.flush()
    earned = set(
        await db.scalars(
            select(UserAchievement.achievement_id).where(UserAchievement.user_id == user_id)
        )
    )
    candidates = [a for a in await db.scalars(select(Achievement)) if a.id not in earned]
    if not candidates:
        return []

    stats = await stats_for(db, user_id)
    met = {a.id: a for a in candidates if _meets(a.requirements, stats)}
    if not met:
        return []
    # Only the rows inserted now pay XP: one earned at the same moment by
    # another request is skipped by the conflict clause and not paid twice.
    inserted = list(
        await db.scalars(
            insert(UserAchievement)
            .values([{"user_id": user_id, "achievement_id": a_id} for a_id in met])
            .on_conflict_do_nothing(index_elements=["user_id", "achievement_id"])
            .returning(UserAchievement.achievement_id)
        )
    )
    reward = sum(met[a_id].xp_reward or 0 for a_id in inserted)
    if reward:
        profile = await db.get(Profile, user_id, with_for_update=True)
        if profile is not None:
            add_xp(profile, reward)
    return inserted

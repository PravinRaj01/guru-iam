"""/profiles: the signed-in user's own profile (MIGRATION_PLAN.md §5, Part 3).

Every route works on `current_user.id` only; there is no way to address
another user's profile here. Replaces direct `supabase.from("profiles")`
reads and writes and the reset-user-data Edge Function.
"""

from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import delete, select

from app.api.deps import CurrentUser, DbSession
from app.models.ai import AIIntervention, AIObservabilityLog, UserAIModel
from app.models.chat import ChatMessage, Conversation
from app.models.community import CommunityComment, CommunityInteraction, CommunityReaction
from app.models.goals import Goal, GoalCompletion, UserAchievement
from app.models.journal import JournalEntry
from app.models.notifications import Notification, PushDevice, PushSubscription
from app.models.profile import OnlineMember, Profile
from app.models.recovery import (
    CheckIn,
    CopingActivity,
    CopingUse,
    Motivation,
    Reflection,
    Relapse,
    Supporter,
    Trigger,
)
from app.models.wearables import BiometricLog, PhoneHealthLink
from app.schemas.profile import NULLABLE_UPDATE_FIELDS, LevelUp, ProfileRead, ProfileUpdate
from app.services.achievements import award_earned

router = APIRouter(prefix="/profiles", tags=["profiles"])

# Changing these can earn a streak or days-sober achievement.
_AWARD_FIELDS = {"current_streak", "longest_streak", "sobriety_start_date"}

# What "Reset account" clears, as reset-user-data did: every row the user
# created, but not the account, its roles or its sessions.
RESET_MODELS = (
    CommunityComment,
    CommunityReaction,
    GoalCompletion,
    ChatMessage,
    CheckIn,
    JournalEntry,
    Goal,
    UserAchievement,
    CopingActivity,
    CopingUse,
    Relapse,
    Trigger,
    Motivation,
    Reflection,
    CommunityInteraction,
    Conversation,
    BiometricLog,
    AIIntervention,
    AIObservabilityLog,
    Supporter,
    PushSubscription,
    PushDevice,  # its tickets go with it
    Notification,
    OnlineMember,
    UserAIModel,  # the stored key goes too
    PhoneHealthLink,  # and the AI choice made with it
)


async def _own_profile(db: DbSession, user: CurrentUser) -> Profile:
    profile = await db.scalar(select(Profile).where(Profile.id == user.id))
    if profile is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profile not found")
    return profile


@router.get("/me", response_model=ProfileRead)
async def read_my_profile(current_user: CurrentUser, db: DbSession) -> Profile:
    return await _own_profile(db, current_user)


@router.patch("/me", response_model=ProfileRead)
async def update_my_profile(
    payload: ProfileUpdate, current_user: CurrentUser, db: DbSession
) -> Profile:
    changes = payload.model_dump(exclude_unset=True)
    refused = [k for k, v in changes.items() if v is None and k not in NULLABLE_UPDATE_FIELDS]
    if refused:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"These fields can't be empty: {', '.join(sorted(refused))}",
        )

    changes.pop("level", None)  # follows the XP now (#244); old clients still send it
    profile = await _own_profile(db, current_user)
    for field, value in changes.items():
        setattr(profile, field, value)
    if changes.keys() & _AWARD_FIELDS:
        await award_earned(db, current_user.id)
    await db.commit()
    await db.refresh(profile)
    return profile


@router.post("/me/level-up", response_model=LevelUp)
async def claim_level_up(current_user: CurrentUser, db: DbSession) -> LevelUp:
    """Claims the level-up moment for the member's newest level (#244). The
    row is locked, so when the web and the app ask at once only the first
    gets `celebrate: true` and the moment shows once."""
    profile = await db.scalar(
        select(Profile).where(Profile.id == current_user.id).with_for_update()
    )
    if profile is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profile not found")
    level = profile.level or 1
    seen = profile.level_celebrated
    if seen >= level:
        return LevelUp(celebrate=False, from_level=level, to_level=level)
    profile.level_celebrated = level
    await db.commit()
    return LevelUp(celebrate=True, from_level=seen, to_level=level)


@router.post("/me/reset", response_model=ProfileRead)
async def reset_my_data(current_user: CurrentUser, db: DbSession) -> Profile:
    """Deletes everything the user has recorded and starts their profile over
    (back to onboarding). The account itself stays."""
    profile = await _own_profile(db, current_user)
    for model in RESET_MODELS:
        await db.execute(delete(model).where(model.user_id == current_user.id))

    profile.current_streak = 0
    profile.longest_streak = 0
    profile.xp = 0
    profile.level = 1
    profile.level_celebrated = 1
    profile.points = 0
    profile.sobriety_start_date = datetime.now(UTC)
    profile.last_check_in = None
    profile.onboarding_completed = False
    await db.commit()
    await db.refresh(profile)
    return profile

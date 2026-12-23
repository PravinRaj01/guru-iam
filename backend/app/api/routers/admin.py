"""Admin-only routes: the AI model health check (AI_PLAN.md §5), the admin
panel's test notification (MIGRATION_PLAN.md §8), and the totals the admin
screens show (#27)."""

import logging
import uuid
from datetime import tzinfo
from typing import Annotated, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import exists, or_, select

from app.api.deps import DbSession, require_admin
from app.models.notifications import PushDevice, PushSubscription
from app.models.profile import Profile
from app.models.users import User
from app.schemas.admin import (
    AIAnalytics,
    AIStats,
    InterventionsReport,
    InterventionStats,
    RecentError,
    UsageStats,
    UserStats,
)
from app.schemas.push import PushSent
from app.services import admin_stats, delivery, llm_gateway, push

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/admin", tags=["admin"])

AdminUser = Annotated[User, Depends(require_admin)]


class ModelHealth(BaseModel):
    chain: str
    model: str  # provider:model
    status: Literal["ok", "no-key", "model-gone", "auth", "unknown"]
    detail: str = ""


class AIHealth(BaseModel):
    ok: bool  # every model with a key is still offered
    models: list[ModelHealth]


@router.get("/ai/health", response_model=AIHealth)
async def ai_health(_admin: AdminUser) -> AIHealth:
    """Whether every model named in the chains still exists, from each
    provider's free model list (no tokens spent). A retired model shows as
    `model-gone`; that's how the old coach router broke unnoticed."""
    rows = await llm_gateway.check_models()
    models = [
        ModelHealth(chain=r.chain, model=r.label, status=r.status, detail=r.detail) for r in rows
    ]
    return AIHealth(ok=all(m.status in ("ok", "no-key") for m in models), models=models)


# --- the test notification -------------------------------------------------------


class PushUser(BaseModel):
    id: uuid.UUID
    pseudonym: str | None
    subscribed: bool  # has a push subscription, so a test can reach them


class AdminTestPush(BaseModel):
    user_id: uuid.UUID


TEST_TITLE = "🧪 Test Notification"
TEST_BODY = (
    "This is a test push notification from the Admin Panel. "
    "If you see this, notifications are working!"
)


def _require_push() -> None:
    if not push.configured():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Notifications aren't set up on this server."
        )


@router.get("/push/users", response_model=list[PushUser])
async def push_users(_admin: AdminUser, db: DbSession) -> list[PushUser]:
    """Every user's pseudonym and whether they have notifications on, those
    with them first. Pseudonyms only, as the old panel showed."""
    subscribed = or_(
        exists().where(PushSubscription.user_id == Profile.id),
        exists().where(PushDevice.user_id == Profile.id),
    )
    rows = await db.execute(
        select(Profile.id, Profile.pseudonym, subscribed.label("subscribed")).order_by(
            subscribed.desc(), Profile.pseudonym
        )
    )
    return [PushUser(id=r.id, pseudonym=r.pseudonym, subscribed=r.subscribed) for r in rows]


@router.post("/push/test", response_model=PushSent)
async def push_test(body: AdminTestPush, admin: AdminUser, db: DbSession) -> PushSent:
    """The panel's fixed test message to one user's browser and phones."""
    _require_push()
    recipient = await delivery.recipient(db, body.user_id)
    if not recipient.reachable:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That user hasn't turned on notifications.")
    message = push.notification(TEST_TITLE, TEST_BODY, "/settings", {"type": "admin_test"})
    await db.commit()
    batch = await delivery.send([(recipient, message)])
    await delivery.record(db, batch)
    await db.commit()
    outcome = batch.outcomes[0]
    logger.info("Admin %s sent a test notification to %s: %s", admin.id, body.user_id, outcome)
    if not outcome.sent and not outcome.failed:
        raise HTTPException(
            status.HTTP_410_GONE, "That user's subscription had expired, so it was removed."
        )
    if not outcome.sent:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY, "The push service didn't accept the notification."
        )
    return PushSent(success=True, message="Notification sent")


# --- the admin screens' totals (#27) -----------------------------------------------


def _zone(tz: Annotated[str, Query(max_length=64)] = "UTC") -> tzinfo:
    """The admin's time zone, for "today". An unknown name is a 422, not UTC
    in disguise."""
    try:
        return ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Unknown time zone.") from None


@router.get("/stats/usage", response_model=UsageStats)
async def usage_stats(_admin: AdminUser, db: DbSession) -> UsageStats:
    return await admin_stats.usage(db)


@router.get("/stats/ai", response_model=AIStats)
async def ai_stats(
    _admin: AdminUser, db: DbSession, zone: Annotated[tzinfo, Depends(_zone)]
) -> AIStats:
    return await admin_stats.ai(db, zone)


@router.get("/stats/interventions", response_model=InterventionStats)
async def intervention_stats(_admin: AdminUser, db: DbSession) -> InterventionStats:
    return await admin_stats.interventions(db)


@router.get("/errors/recent", response_model=list[RecentError])
async def recent_errors(
    _admin: AdminUser, db: DbSession, limit: Annotated[int, Query(ge=1, le=500)] = 10
) -> list[RecentError]:
    return await admin_stats.recent_errors(db, limit)


@router.get("/stats/users", response_model=UserStats)
async def user_stats(_admin: AdminUser, db: DbSession) -> UserStats:
    return await admin_stats.users(db)


# The screens' date filter: the last 7, 30 or 90 days, or every row when left out.
Days = Annotated[int | None, Query(ge=1, le=366)]


@router.get("/ai/analytics", response_model=AIAnalytics)
async def ai_analytics(_admin: AdminUser, db: DbSession, days: Days = None) -> AIAnalytics:
    """The AI Analytics screen: latency, volume and breakdowns over every call,
    or over the last `days` days."""
    return await admin_stats.ai_analytics(db, days=days)


@router.get("/interventions", response_model=InterventionsReport)
async def interventions_report(
    _admin: AdminUser,
    db: DbSession,
    zone: Annotated[tzinfo, Depends(_zone)],
    days: Days = None,
) -> InterventionsReport:
    """The Interventions screen: totals, feedback, risk, days and the latest
    20, without any message or user; over the last `days` days when given."""
    return await admin_stats.interventions_report(db, zone, days=days)

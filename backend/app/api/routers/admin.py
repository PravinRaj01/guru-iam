"""Admin-only routes: the AI model health check (AI_PLAN.md §5) and the
admin panel's test notification (MIGRATION_PLAN.md §8). The other admin
screens move here in #27."""

import logging
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import exists, select

from app.api.deps import DbSession, require_admin
from app.models.notifications import PushSubscription
from app.models.profile import Profile
from app.models.users import User
from app.schemas.push import PushSent
from app.services import llm_gateway, push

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
    subscribed = exists().where(PushSubscription.user_id == Profile.id)
    rows = await db.execute(
        select(Profile.id, Profile.pseudonym, subscribed.label("subscribed")).order_by(
            subscribed.desc(), Profile.pseudonym
        )
    )
    return [PushUser(id=r.id, pseudonym=r.pseudonym, subscribed=r.subscribed) for r in rows]


@router.post("/push/test", response_model=PushSent)
async def push_test(body: AdminTestPush, admin: AdminUser, db: DbSession) -> PushSent:
    """The panel's fixed test message to one user's device."""
    _require_push()
    subscription = await db.scalar(
        select(PushSubscription).where(PushSubscription.user_id == body.user_id)
    )
    if subscription is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That user hasn't turned on notifications.")
    message = push.notification(TEST_TITLE, TEST_BODY, "/settings", {"type": "admin_test"})
    result = await push.deliver(db, subscription, message)
    await db.commit()
    logger.info("Admin %s sent a test notification to %s: %s", admin.id, body.user_id, result)
    if result.gone:
        raise HTTPException(
            status.HTTP_410_GONE, "That user's subscription had expired, so it was removed."
        )
    if not result.sent:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY, "The push service didn't accept the notification."
        )
    return PushSent(success=True, message="Notification sent")

"""Admin-only routes. For now, the AI model health check (AI_PLAN.md §5)."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.api.deps import require_admin
from app.models.users import User
from app.services import llm_gateway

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

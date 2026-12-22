"""Guru API: the FastAPI backend that replaces Supabase.

Run locally with `uvicorn main:app --reload` (docs at /docs). Routers are
mounted under /api/v1 as each part of the migration adds them
(MIGRATION_PLAN.md §6).
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routers.admin import router as admin_router
from app.api.routers.ai import router as ai_router
from app.api.routers.ai_models import router as ai_models_router
from app.api.routers.auth import router as auth_router
from app.api.routers.chat import router as chat_router
from app.api.routers.coach import router as coach_router
from app.api.routers.community import router as community_router
from app.api.routers.cron import router as cron_router
from app.api.routers.goals import router as goals_router
from app.api.routers.journal import router as journal_router
from app.api.routers.notifications import router as notifications_router
from app.api.routers.profiles import router as profiles_router
from app.api.routers.push import router as push_router
from app.api.routers.recovery import router as recovery_router
from app.api.routers.wearables import router as wearables_router
from app.core.config import settings

_IS_PRODUCTION = settings.environment == "production"

# The interactive docs list every route and schema, so production hides them.
app = FastAPI(
    title="Guru API",
    docs_url=None if _IS_PRODUCTION else "/docs",
    redoc_url=None if _IS_PRODUCTION else "/redoc",
    openapi_url=None if _IS_PRODUCTION else "/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    # None, not "": Starlette treats an empty pattern as matching every origin.
    allow_origin_regex=settings.cors_origin_regex or None,
    # Auth is a bearer token in a header, never a cookie.
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router, prefix="/api/v1")
app.include_router(profiles_router, prefix="/api/v1")
app.include_router(recovery_router, prefix="/api/v1")
app.include_router(goals_router, prefix="/api/v1")
app.include_router(journal_router, prefix="/api/v1")
app.include_router(wearables_router, prefix="/api/v1")
app.include_router(chat_router, prefix="/api/v1")
app.include_router(community_router, prefix="/api/v1")
app.include_router(admin_router, prefix="/api/v1")
app.include_router(ai_router, prefix="/api/v1")
app.include_router(coach_router, prefix="/api/v1")
app.include_router(ai_models_router, prefix="/api/v1")
app.include_router(notifications_router, prefix="/api/v1")
app.include_router(push_router, prefix="/api/v1")
app.include_router(cron_router, prefix="/api/v1")


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}

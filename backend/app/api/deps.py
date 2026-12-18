"""Request dependencies: the database session and the signed-in user.

Every user-owned query in a router filters on `current_user.id`; these
dependencies are where that id comes from (MIGRATION_PLAN.md §5).
"""

import hmac
from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import InvalidTokenError, decode_access_token
from app.db.session import get_db
from app.models.users import AppRole, User, UserRole

__all__ = [
    "get_db",
    "require_user",
    "require_admin",
    "require_moderator",
    "require_cron",
    "user_roles",
]

_bearer = HTTPBearer(auto_error=False)

_NOT_AUTHENTICATED = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Not authenticated",
    headers={"WWW-Authenticate": "Bearer"},
)


async def require_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> User:
    if credentials is None:
        raise _NOT_AUTHENTICATED
    try:
        user_id = decode_access_token(credentials.credentials)
    except InvalidTokenError as exc:
        raise _NOT_AUTHENTICATED from exc

    user = await db.get(User, user_id)
    if user is None or not user.is_active:
        raise _NOT_AUTHENTICATED
    return user


async def user_roles(db: AsyncSession, user: User) -> list[AppRole]:
    rows = await db.scalars(select(UserRole.role).where(UserRole.user_id == user.id))
    return sorted(rows.all())


def _require_any_role(*allowed: AppRole):
    async def dependency(
        user: Annotated[User, Depends(require_user)],
        db: Annotated[AsyncSession, Depends(get_db)],
    ) -> User:
        roles = await user_roles(db, user)
        if not set(roles) & set(allowed):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not allowed")
        return user

    return dependency


# Replaces the check-admin-status Edge Function and has_role() in RLS.
require_admin = _require_any_role(AppRole.admin)
# Community moderation: admins can moderate too.
require_moderator = _require_any_role(AppRole.admin, AppRole.moderator)


async def require_cron(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> None:
    """Scheduled jobs: `Authorization: Bearer <CRON_SECRET>`. The Supabase
    functions they replace ran with `verify_jwt = false`."""
    if not settings.cron_secret:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Scheduled jobs are off.")
    given = credentials.credentials if credentials else ""
    if not hmac.compare_digest(given.encode(), settings.cron_secret.encode()):
        raise _NOT_AUTHENTICATED


CurrentUser = Annotated[User, Depends(require_user)]
DbSession = Annotated[AsyncSession, Depends(get_db)]


async def use_own_model(current_user: CurrentUser, db: DbSession) -> None:
    """On every route that can call a model: the user's own model for this
    request when they have one (AI_PLAN.md §6a), the shared providers when not.
    It's set on every such request, so nothing carries over from an earlier one."""
    from app.services.ai import own_model  # the AI stack loads only where it's used

    try:
        await own_model.use_for(db, current_user.id)
    except own_model.OwnModelError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.message) from None

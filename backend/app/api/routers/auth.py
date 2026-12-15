"""/auth: signup, login, refresh, logout and the current user (MIGRATION_PLAN.md §4).

Replaces Supabase Auth and the check-admin-status Edge Function. Sessions are
a 15-minute access token plus a 30-day refresh token that rotates on every
use. Presenting a refresh token that was already rotated away means it leaked
or was replayed, so every session of that user is revoked.
"""

import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentUser, DbSession, user_roles
from app.core.security import (
    create_access_token,
    hash_password,
    hash_refresh_token,
    new_refresh_token,
    verify_password,
)
from app.models.chat import ChatMessage
from app.models.community import CommunityReaction
from app.models.goals import GoalCompletion
from app.models.notifications import NotificationDelivery
from app.models.profile import Profile
from app.models.users import RefreshToken, User
from app.schemas.auth import (
    LoginRequest,
    RefreshRequest,
    SessionResponse,
    SignupRequest,
    UserRead,
)
from app.services import login_throttle

router = APIRouter(prefix="/auth", tags=["auth"])

# Hashed once at import, so a login for an unknown email still spends one real
# argon2 verify. Otherwise "no such email" would answer measurably faster than
# "wrong password" and reveal which emails have accounts.
_DUMMY_HASH = hash_password("timing-equaliser-not-a-real-password")

# Two tabs refreshing with the same token at the same moment is a race, not a
# replay. Within this window a reused token is refused without revoking the
# user's other sessions.
_ROTATION_GRACE = timedelta(seconds=60)

_INVALID_LOGIN = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password"
)
_INVALID_REFRESH = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired. Please sign in again."
)
_TOO_MANY = HTTPException(
    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
    detail="Too many attempts. Please wait a few minutes and try again.",
)


async def _start_session(
    db: DbSession, user: User, request: Request
) -> tuple[SessionResponse, uuid.UUID]:
    """Adds a refresh-token row and builds the response; the caller commits.
    Also returns the new row's id, for rotation."""
    refresh_token, token_hash, expires_at = new_refresh_token()
    row = RefreshToken(
        id=uuid.uuid4(),
        user_id=user.id,
        token_hash=token_hash,
        expires_at=expires_at,
        user_agent=(request.headers.get("user-agent") or "")[:300] or None,
    )
    db.add(row)
    access_token, expires_in = create_access_token(user.id)
    response = SessionResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_in=expires_in,
        user=await _user_read(db, user),
    )
    return response, row.id


async def _user_read(db: DbSession, user: User) -> UserRead:
    return UserRead(
        id=user.id, email=user.email, roles=await user_roles(db, user), created_at=user.created_at
    )


@router.post("/signup", response_model=SessionResponse, status_code=status.HTTP_201_CREATED)
async def signup(payload: SignupRequest, request: Request, db: DbSession) -> SessionResponse:
    ip = login_throttle.client_ip(request)
    if await login_throttle.is_limited(db, email=payload.email, ip=ip):
        raise _TOO_MANY

    user = User(email=payload.email, password_hash=hash_password(payload.password))
    db.add(user)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This email is already registered. Please sign in.",
        ) from exc

    # What Supabase's handle_new_user trigger did.
    db.add(Profile(id=user.id, pseudonym=(payload.pseudonym or "").strip() or "Anonymous"))
    login_throttle.record(db, email=payload.email, ip=ip, succeeded=True)
    session, _ = await _start_session(db, user, request)
    await db.commit()
    return session


@router.post("/login", response_model=SessionResponse)
async def login(payload: LoginRequest, request: Request, db: DbSession) -> SessionResponse:
    ip = login_throttle.client_ip(request)
    if await login_throttle.is_limited(db, email=payload.email, ip=ip):
        raise _TOO_MANY

    user = await db.scalar(select(User).where(User.email == payload.email))
    valid, new_hash = verify_password(
        payload.password, user.password_hash if user is not None else _DUMMY_HASH
    )
    succeeded = user is not None and user.is_active and valid
    login_throttle.record(db, email=payload.email, ip=ip, succeeded=succeeded)

    if not succeeded:
        await db.commit()
        raise _INVALID_LOGIN

    if new_hash is not None:
        # A bcrypt hash copied from Supabase, now replaced with argon2.
        user.password_hash = new_hash
    user.last_sign_in_at = datetime.now(UTC)
    session, _ = await _start_session(db, user, request)
    await db.commit()
    return session


@router.post("/refresh", response_model=SessionResponse)
async def refresh(payload: RefreshRequest, request: Request, db: DbSession) -> SessionResponse:
    now = datetime.now(UTC)
    # Locked so two concurrent refreshes with one token can't both rotate it.
    current = await db.scalar(
        select(RefreshToken)
        .where(RefreshToken.token_hash == hash_refresh_token(payload.refresh_token))
        .with_for_update()
    )
    if current is None:
        raise _INVALID_REFRESH

    if current.revoked_at is not None:
        if current.replaced_by is not None and now - current.revoked_at > _ROTATION_GRACE:
            # A rotated-away token came back: treat it as stolen.
            await db.execute(
                update(RefreshToken)
                .where(RefreshToken.user_id == current.user_id, RefreshToken.revoked_at.is_(None))
                .values(revoked_at=now)
            )
            await db.commit()
        raise _INVALID_REFRESH

    if current.expires_at <= now:
        raise _INVALID_REFRESH

    user = await db.get(User, current.user_id)
    if user is None or not user.is_active:
        raise _INVALID_REFRESH

    session, replacement_id = await _start_session(db, user, request)
    await db.flush()  # the replacement must exist before the FK points at it
    current.revoked_at = now
    current.replaced_by = replacement_id
    await db.commit()
    return session


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(payload: RefreshRequest, db: DbSession) -> Response:
    """Revokes the given refresh token. Always 204, so it reveals nothing
    about whether the token existed. The access token simply expires."""
    await db.execute(
        update(RefreshToken)
        .where(
            RefreshToken.token_hash == hash_refresh_token(payload.refresh_token),
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=datetime.now(UTC))
    )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=UserRead)
async def me(current_user: CurrentUser, db: DbSession) -> UserRead:
    """The signed-in user and their roles. Replaces check-admin-status."""
    return await _user_read(db, current_user)


# Tables whose user_id has no foreign key in the live schema, so deleting the
# user doesn't cascade to them. Every other user-owned table cascades.
_UNLINKED_MODELS = (ChatMessage, CommunityReaction, GoalCompletion, NotificationDelivery)


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
async def delete_account(current_user: CurrentUser, db: DbSession) -> Response:
    """Deletes the account and everything it owns. Before, "Delete account"
    could only wipe the data rows; the Supabase login itself stayed."""
    for model in _UNLINKED_MODELS:
        await db.execute(delete(model).where(model.user_id == current_user.id))
    await db.execute(delete(User).where(User.id == current_user.id))
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)

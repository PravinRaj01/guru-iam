"""/auth: signup, login, Google sign-in, refresh, logout and the current user
(MIGRATION_PLAN.md §4, #168).

Replaces Supabase Auth and the check-admin-status Edge Function. Sessions are
a 15-minute access token plus a 30-day refresh token that rotates on every
use. Presenting a refresh token that was already rotated away means it leaked
or was replayed, so every session of that user is revoked.
"""

import logging
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response, status
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentUser, DbSession, user_roles
from app.core.config import settings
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
from app.models.users import GoogleAccount, RefreshToken, User
from app.schemas.auth import (
    EmailTokenRequest,
    ForgotPasswordRequest,
    GoogleSignInRequest,
    LoginRequest,
    PasswordChangeRequest,
    RefreshRequest,
    ResetPasswordRequest,
    SessionResponse,
    SignupRequest,
    UserRead,
)
from app.services import account_email, google_signin, login_throttle, mailer

logger = logging.getLogger(__name__)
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
_INVALID_GOOGLE = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Google sign-in didn't work. Please try again.",
)
# 400, not 401: the clients read a 401 as an expired session and sign out.
_WRONG_CURRENT_PASSWORD = HTTPException(
    status_code=status.HTTP_400_BAD_REQUEST, detail="Your current password is wrong."
)
_GOOGLE_NOT_CONFIRMED = HTTPException(
    status_code=status.HTTP_400_BAD_REQUEST,
    detail="Google didn't confirm it's you. Please try again.",
)
# How long a Google confirmation counts as fresh for adding a password.
_GOOGLE_CONFIRM_WINDOW = timedelta(minutes=10)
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
        id=user.id,
        email=user.email,
        roles=await user_roles(db, user),
        created_at=user.created_at,
        has_password=user.password_hash is not None,
        needs_email_confirmation=mailer.configured() and user.email_confirmed_at is None,
    )


@router.post("/signup", response_model=SessionResponse, status_code=status.HTTP_201_CREATED)
async def signup(
    payload: SignupRequest, request: Request, db: DbSession, background: BackgroundTasks
) -> SessionResponse:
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
    profile = Profile(id=user.id, pseudonym=(payload.pseudonym or "").strip() or "Anonymous")
    if payload.language:
        profile.preferred_language = payload.language
    db.add(profile)
    login_throttle.record(db, email=payload.email, ip=ip, succeeded=True)
    # The confirmation link (#145) goes out after the response, so a slow
    # mail server never holds up sign-up.
    link = account_email.issue(db, user, account_email.CONFIRM) if mailer.configured() else None
    session, _ = await _start_session(db, user, request)
    await db.commit()
    if link:
        background.add_task(
            account_email.send, user.email, account_email.CONFIRM, link, payload.language
        )
    return session


@router.post("/login", response_model=SessionResponse)
async def login(payload: LoginRequest, request: Request, db: DbSession) -> SessionResponse:
    ip = login_throttle.client_ip(request)
    if await login_throttle.is_limited(db, email=payload.email, ip=ip):
        raise _TOO_MANY

    user = await db.scalar(select(User).where(User.email == payload.email))
    # A Google-only account has no password: check the dummy hash so it takes
    # as long as any other refusal.
    stored = user.password_hash if user is not None else None
    valid, new_hash = verify_password(payload.password, stored or _DUMMY_HASH)
    succeeded = user is not None and user.is_active and stored is not None and valid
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


@router.post("/google", response_model=SessionResponse)
async def google_sign_in(
    payload: GoogleSignInRequest, request: Request, db: DbSession
) -> SessionResponse:
    """Signs in with the ID token from Google's button (#168): a linked
    Google account signs in, a new email gets a confirmed account and then
    onboarding, and an email that already has an account is linked to it."""
    if not settings.google_signin_client_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google sign-in isn't set up.",
        )
    ip = login_throttle.client_ip(request)
    # Before the token is checked there's no trustworthy email, so bad tokens
    # count against the IP under a key of their own, never a real address.
    bad_token_key = f"google:{ip}"
    if await login_throttle.is_limited(db, email=bad_token_key, ip=ip):
        raise _TOO_MANY

    try:
        identity = await google_signin.verify(payload.credential)
    except google_signin.InvalidGoogleToken as exc:
        # The reason only (a bad key, a clock difference, a wrong audience),
        # never the token, so failures can be told apart in the logs (#221).
        logger.warning("Google sign-in refused: %s", exc)
        login_throttle.record(db, email=bad_token_key, ip=ip, succeeded=False)
        await db.commit()
        raise _INVALID_GOOGLE from exc

    now = datetime.now(UTC)
    link = await db.get(GoogleAccount, identity.sub)
    if link is not None:
        user = await db.get(User, link.user_id)
        link.email = identity.email
        if user is not None:
            await _name_from_google(db, user, identity.first_name)
    else:
        user = await _user_for_new_link(db, identity.email, now, identity.first_name)
        db.add(GoogleAccount(sub=identity.sub, user_id=user.id, email=identity.email))
        try:
            await db.flush()
        except IntegrityError as exc:  # the same account linked in another tab
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This Google account was just linked. Please try again.",
            ) from exc

    if user is None or not user.is_active:
        login_throttle.record(db, email=identity.email, ip=ip, succeeded=False)
        await db.commit()
        raise _INVALID_GOOGLE

    user.last_sign_in_at = now
    login_throttle.record(db, email=identity.email, ip=ip, succeeded=True)
    session, _ = await _start_session(db, user, request)
    await db.commit()
    return session


async def _name_from_google(db: DbSession, user: User, first_name: str | None) -> None:
    """Gives an account Google created, still called "Anonymous", the Google
    first name (#204). An account with a password signed up through the form,
    so whatever name it has was the member's choice and stays."""
    if not first_name or user.password_hash is not None:
        return
    profile = await db.get(Profile, user.id)
    if profile is not None and (profile.pseudonym or "Anonymous") == "Anonymous":
        profile.pseudonym = first_name


async def _user_for_new_link(
    db: DbSession, email: str, now: datetime, first_name: str | None = None
) -> User:
    """The account a Google account not seen before belongs to: the one with
    its email, or a new one. The caller adds the link and commits."""
    user = await db.scalar(select(User).where(User.email == email).with_for_update())
    if user is None:
        # Google has verified the address, so the account starts confirmed.
        user = User(email=email, password_hash=None, email_confirmed_at=now)
        db.add(user)
        try:
            await db.flush()
        except IntegrityError as exc:  # signed up with this email a moment ago
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This email was just registered. Please try again.",
            ) from exc
        # The Google first name (#204); members can change it in Settings.
        db.add(Profile(id=user.id, pseudonym=first_name or "Anonymous"))
        return user

    already = await db.scalar(select(GoogleAccount.sub).where(GoogleAccount.user_id == user.id))
    if already is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This email is linked to a different Google account.",
        )
    if user.email_confirmed_at is None:
        # Whoever registered this address never proved they own it, and
        # Google just showed that this person does. The old password stops
        # working and its sessions end, so a squatter can't stay signed in.
        user.password_hash = None
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        user.email_confirmed_at = now
    return user


_BAD_LINK = HTTPException(
    status_code=status.HTTP_400_BAD_REQUEST,
    detail="This link has expired or was already used.",
)
_NO_EMAIL = HTTPException(
    status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Email isn't set up on this server."
)


async def _language(db: DbSession, user: User) -> str | None:
    return await db.scalar(select(Profile.preferred_language).where(Profile.id == user.id))


@router.post("/email/confirm", status_code=status.HTTP_204_NO_CONTENT)
async def confirm_email(payload: EmailTokenRequest, db: DbSession) -> Response:
    """Opens from the link in the confirmation email (#145). Works signed in
    or not: the link itself proves the address."""
    user = await account_email.use(db, payload.token, account_email.CONFIRM)
    if user is None:
        await db.rollback()
        raise _BAD_LINK
    if user.email_confirmed_at is None:
        user.email_confirmed_at = datetime.now(UTC)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/email/resend", status_code=status.HTTP_202_ACCEPTED)
async def resend_confirmation(
    current_user: CurrentUser, db: DbSession, background: BackgroundTasks
) -> Response:
    """Sends a new confirmation link, a few times per quarter hour at most."""
    if not mailer.configured():
        raise _NO_EMAIL
    if current_user.email_confirmed_at is not None:
        return Response(status_code=status.HTTP_202_ACCEPTED)
    now = datetime.now(UTC)
    if (
        await account_email.recent_count(db, current_user, account_email.CONFIRM, now)
        >= account_email.RESEND_LIMIT
    ):
        raise _TOO_MANY
    link = account_email.issue(db, current_user, account_email.CONFIRM, now)
    language = await _language(db, current_user)
    await db.commit()
    background.add_task(
        account_email.send, current_user.email, account_email.CONFIRM, link, language
    )
    return Response(status_code=status.HTTP_202_ACCEPTED)


@router.post("/password/forgot", status_code=status.HTTP_202_ACCEPTED)
async def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: DbSession,
    background: BackgroundTasks,
) -> Response:
    """Emails a reset link if the address has an account. The answer is the
    same either way, so it never tells anyone whether an email is registered."""
    if not mailer.configured():
        raise _NO_EMAIL
    ip = login_throttle.client_ip(request)
    # Counted under a key of its own, so reset requests never lock sign-in.
    key = f"reset:{payload.email}"
    if await login_throttle.is_limited(db, email=key, ip=ip):
        raise _TOO_MANY
    login_throttle.record(db, email=key, ip=ip, succeeded=False)

    now = datetime.now(UTC)
    user = await db.scalar(select(User).where(User.email == payload.email))
    link = language = None
    if (
        user is not None
        and user.is_active
        and await account_email.recent_count(db, user, account_email.RESET, now)
        < account_email.RESEND_LIMIT
    ):
        link = account_email.issue(db, user, account_email.RESET, now)
        language = await _language(db, user)
    await db.commit()
    if link and user is not None:
        background.add_task(account_email.send, user.email, account_email.RESET, link, language)
    return Response(status_code=status.HTTP_202_ACCEPTED)


@router.post("/password/reset", response_model=SessionResponse)
async def reset_password(
    payload: ResetPasswordRequest, request: Request, db: DbSession
) -> SessionResponse:
    """Sets a new password from a reset link and signs in. Every other
    session ends, and the link counts as proof of the address."""
    user = await account_email.use(db, payload.token, account_email.RESET)
    if user is None:
        await db.rollback()
        raise _BAD_LINK
    now = datetime.now(UTC)
    user.password_hash = hash_password(payload.password)
    if user.email_confirmed_at is None:
        user.email_confirmed_at = now
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    user.last_sign_in_at = now
    session, _ = await _start_session(db, user, request)
    await db.commit()
    return session


@router.post("/password", response_model=SessionResponse)
async def change_password(
    payload: PasswordChangeRequest,
    current_user: CurrentUser,
    request: Request,
    db: DbSession,
    background: BackgroundTasks,
) -> SessionResponse:
    """Changes the signed-in member's password, or adds one to an account
    made with Google (#260). A password account proves it's the member with
    the current password; a Google-only account with a Google sign-in from
    the last few minutes, for the Google account linked to it, so a stolen
    session alone can't set a password. Every other session ends and this
    device gets a fresh one, as with a reset, and an email says what changed."""
    ip = login_throttle.client_ip(request)
    key = f"password:{current_user.id}"
    if await login_throttle.is_limited(db, email=key, ip=ip):
        raise _TOO_MANY

    def refuse(error: HTTPException) -> HTTPException:
        login_throttle.record(db, email=key, ip=ip, succeeded=False)
        return error

    now = datetime.now(UTC)
    had_password = current_user.password_hash is not None
    if had_password:
        if not payload.current_password:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail="Enter your current password."
            )
        valid, _ = verify_password(payload.current_password, current_user.password_hash)
        if not valid:
            error = refuse(_WRONG_CURRENT_PASSWORD)
            await db.commit()
            raise error
    else:
        if not payload.google_credential:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail="Confirm with Google first."
            )
        if not settings.google_signin_client_id:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Google sign-in isn't set up.",
            )
        try:
            identity = await google_signin.verify(payload.google_credential)
        except google_signin.InvalidGoogleToken as exc:
            logger.warning("Google confirmation refused: %s", exc)
            error = refuse(_GOOGLE_NOT_CONFIRMED)
            await db.commit()
            raise error from exc
        link = await db.get(GoogleAccount, identity.sub)
        fresh = (
            identity.issued_at is not None and now - identity.issued_at <= _GOOGLE_CONFIRM_WINDOW
        )
        if link is None or link.user_id != current_user.id or not fresh:
            error = refuse(_GOOGLE_NOT_CONFIRMED)
            await db.commit()
            raise error

    login_throttle.record(db, email=key, ip=ip, succeeded=True)
    current_user.password_hash = hash_password(payload.new_password)
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == current_user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    session, _ = await _start_session(db, current_user, request)
    language = await _language(db, current_user)
    await db.commit()
    if mailer.configured():
        notice = account_email.PASSWORD_CHANGED if had_password else account_email.PASSWORD_ADDED
        background.add_task(account_email.notify, current_user.email, notice, language)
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

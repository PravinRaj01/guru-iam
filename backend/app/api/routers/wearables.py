"""Biometric readings (Part 3, #5), the Google Health connection (Part 8, #10)
and the phone health links (#249).

Users list and add only their own readings. Readings from a device are
written by the Google sync or the phone routes below, not through
/biometric-logs. MIGRATION_PLAN.md §8a has the design.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, DbSession
from app.models.profile import Profile
from app.models.wearables import BiometricLog, HealthConnection, PhoneHealthLink
from app.schemas.wearables import (
    AiConsentUpdate,
    BiometricLogCreate,
    BiometricLogRead,
    GoogleAuthorize,
    GoogleAuthorizeRead,
    GoogleCallback,
    HealthConnectionRead,
    PhoneConnect,
    PhoneDays,
    PhoneHealthRead,
    PhonePlatform,
    PhoneSyncRead,
    SyncRead,
)
from app.services import google_health as gh
from app.services.health_sharing import GOOGLE_SOURCE as SOURCE
from app.services.health_sharing import has_own_model
from app.services.recovery import user_zone

NOT_CONNECTED = "Connect Google Health first."
NEEDS_AI_CHOICE = (
    "Agree that the shared AI models may receive your readings, or use your own AI model first."
)

router = APIRouter(tags=["wearables"])


@router.get("/biometric-logs", response_model=list[BiometricLogRead])
async def list_biometric_logs(
    current_user: CurrentUser,
    db: DbSession,
    since: datetime | None = None,
    until: datetime | None = None,
    order: Literal["asc", "desc"] = "desc",
    limit: Annotated[int, Query(ge=1, le=1000)] = 1000,
) -> list[BiometricLog]:
    """Most recent reading first by default, by `logged_at`. `since` and
    `until` are inclusive."""
    query = select(BiometricLog).where(BiometricLog.user_id == current_user.id)
    if since is not None:
        query = query.where(BiometricLog.logged_at >= since)
    if until is not None:
        query = query.where(BiometricLog.logged_at <= until)
    logged = BiometricLog.logged_at
    sort = logged.asc() if order == "asc" else logged.desc().nulls_last()
    return list(await db.scalars(query.order_by(sort, BiometricLog.id).limit(limit)))


@router.post(
    "/biometric-logs", response_model=BiometricLogRead, status_code=status.HTTP_201_CREATED
)
async def create_biometric_log(
    payload: BiometricLogCreate, current_user: CurrentUser, db: DbSession
) -> BiometricLog:
    log = BiometricLog(user_id=current_user.id, **payload.model_dump(exclude_none=True))
    db.add(log)
    await db.commit()
    await db.refresh(log)
    return log


# --- Google Health connection (#10) -----------------------------------------


def _http(error: gh.HealthError) -> HTTPException:
    return HTTPException(status_code=error.status_code, detail=error.detail)


async def _read(
    db: AsyncSession, user_id: uuid.UUID, connection: HealthConnection | None
) -> HealthConnectionRead:
    if connection is None:
        return HealthConnectionRead(available=gh.configured(), connected=False)
    scopes = list(connection.granted_scopes or [])
    consent = connection.ai_consent_at
    return HealthConnectionRead(
        available=gh.configured(),
        connected=True,
        status=connection.status,
        granted_scopes=scopes,
        readings=[name for name, scope in gh.READING_SCOPES.items() if scope in scopes],
        connected_at=connection.connected_at,
        last_synced_at=connection.last_synced_at,
        ai_consent_at=consent,
        ai_uses_readings=consent is not None or await has_own_model(db, user_id),
    )


async def _connection(
    db: AsyncSession, user_id: uuid.UUID, *, lock: bool = False
) -> HealthConnection | None:
    query = select(HealthConnection).where(HealthConnection.user_id == user_id)
    return await db.scalar(query.with_for_update() if lock else query)


async def _access_token(
    db: AsyncSession, connection: HealthConnection, now: datetime, *, force: bool = False
) -> str:
    """The stored access token while it's fresh, else a refreshed one (saved)."""
    expires = connection.access_token_expires_at
    if not force and connection.access_token_enc and expires and expires - gh.EXPIRY_MARGIN > now:
        return gh.decrypt(connection.access_token_enc)
    tokens = await gh.refresh(gh.decrypt(connection.refresh_token_enc), now)
    connection.access_token_enc = gh.encrypt(tokens.access_token)
    connection.access_token_expires_at = tokens.expires_at
    if tokens.refresh_token:
        connection.refresh_token_enc = gh.encrypt(tokens.refresh_token)
    if tokens.scopes:
        connection.granted_scopes = tokens.scopes
    await db.commit()
    return tokens.access_token


@router.get("/wearables/connection", response_model=HealthConnectionRead)
async def get_connection(current_user: CurrentUser, db: DbSession) -> HealthConnectionRead:
    return await _read(db, current_user.id, await _connection(db, current_user.id))


@router.post("/wearables/google/authorize", response_model=GoogleAuthorizeRead)
async def google_authorize(
    current_user: CurrentUser, db: DbSession, payload: GoogleAuthorize | None = None
) -> GoogleAuthorizeRead:
    """Google's consent page for this user. The browser goes there, and Google
    sends it back to /wearables with `code` and `state`.

    The user first chooses where the readings may go (#106): they agree that
    the shared AI models may receive them (`ai_consent`), or they use their own
    model. Without either, there's no connection."""
    ai_consent = payload.ai_consent if payload else False
    try:
        gh.require_configured()
        if not ai_consent and not await has_own_model(db, current_user.id):
            raise gh.HealthError(NEEDS_AI_CHOICE, 400)
        return GoogleAuthorizeRead(url=gh.consent_url(current_user.id, ai_consent=ai_consent))
    except gh.HealthError as error:
        raise _http(error) from error


@router.post("/wearables/google/callback", response_model=HealthConnectionRead)
async def google_callback(
    payload: GoogleCallback, current_user: CurrentUser, db: DbSession
) -> HealthConnectionRead:
    now = datetime.now(UTC)
    try:
        gh.require_configured()
        ai_consent = gh.check_state(payload.state, current_user.id)
        tokens = await gh.exchange_code(payload.code, now)
        try:
            health_user_id = await gh.health_user_id(tokens.access_token)
        except gh.TokenRejected as exc:
            raise gh.HealthError(
                "Google didn't accept that sign-in. Try connecting again.", 400
            ) from exc
        refresh_enc = gh.encrypt(tokens.refresh_token or "")
        access_enc = gh.encrypt(tokens.access_token)
    except gh.HealthError as error:
        raise _http(error) from error

    connection = await _connection(db, current_user.id, lock=True)
    if connection is None:
        connection = HealthConnection(user_id=current_user.id)
        db.add(connection)
    connection.health_user_id = health_user_id or None
    connection.refresh_token_enc = refresh_enc
    connection.access_token_enc = access_enc
    connection.access_token_expires_at = tokens.expires_at
    connection.granted_scopes = tokens.scopes
    connection.status = "active"
    connection.connected_at = now
    # The choice made before this connection; a reconnect asks again.
    connection.ai_consent_at = now if ai_consent else None
    try:
        await db.commit()
    except IntegrityError as exc:  # the same user connecting twice at once
        await db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Already connecting. Refresh the page."
        ) from exc
    return await _read(db, current_user.id, connection)


@router.put("/wearables/connection/ai-consent", response_model=HealthConnectionRead)
async def set_ai_consent(
    payload: AiConsentUpdate, current_user: CurrentUser, db: DbSession
) -> HealthConnectionRead:
    """Lets the shared AI models receive the readings (`consent: true`), or
    stops it. Readings already synced follow the new choice straight away."""
    connection = await _connection(db, current_user.id, lock=True)
    if connection is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_CONNECTED)
    if payload.consent:
        connection.ai_consent_at = connection.ai_consent_at or datetime.now(UTC)
    else:
        connection.ai_consent_at = None
    await db.commit()
    return await _read(db, current_user.id, connection)


async def _mark_reconnect(db: AsyncSession, connection: HealthConnection) -> HTTPException:
    connection.status = "needs_reconnect"
    connection.access_token_enc = None
    connection.access_token_expires_at = None
    await db.commit()
    return HTTPException(status.HTTP_409_CONFLICT, gh.RECONNECT)


@router.post("/wearables/sync", response_model=SyncRead)
async def sync(current_user: CurrentUser, db: DbSession) -> SyncRead:
    """Today's readings (the user's local day) into one `google_health` row:
    a second sync the same day updates that row instead of adding one."""
    now = datetime.now(UTC)
    if not gh.configured():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, gh.NOT_CONFIGURED)
    connection = await _connection(db, current_user.id)
    if connection is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_CONNECTED)
    if connection.status == "needs_reconnect":
        raise HTTPException(status.HTTP_409_CONFLICT, gh.RECONNECT)

    preferences = await db.scalar(
        select(Profile.notification_preferences).where(Profile.id == current_user.id)
    )
    zone = user_zone(preferences)
    day = gh.local_day(zone, now)
    scopes = list(connection.granted_scopes or [])
    try:
        token = await _access_token(db, connection, now)
        try:
            reading = await gh.fetch_day(token, scopes, day)
        except gh.TokenRejected:
            token = await _access_token(db, connection, now, force=True)
            reading = await gh.fetch_day(token, scopes, day)
    except (gh.NeedsReconnect, gh.TokenRejected) as exc:
        raise await _mark_reconnect(db, connection) from exc
    except gh.HealthError as error:
        raise _http(error) from error

    # Lock the connection while writing, so two syncs at once can't both add a row.
    locked = await _connection(db, current_user.id, lock=True)
    if locked is None:  # disconnected while Google was answering
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_CONNECTED)
    values = reading.values()
    row: BiometricLog | None = None
    if values:
        start, end = gh.day_bounds(day, zone)
        row = await db.scalar(
            select(BiometricLog)
            .where(
                BiometricLog.user_id == current_user.id,
                BiometricLog.source == SOURCE,
                BiometricLog.logged_at >= start,
                BiometricLog.logged_at < end,
            )
            .order_by(BiometricLog.logged_at.desc())
            .limit(1)
        )
        if row is None:
            row = BiometricLog(user_id=current_user.id, source=SOURCE, **values)
            db.add(row)
        else:
            for name, value in values.items():
                setattr(row, name, value)
        row.logged_at = now
    locked.last_synced_at = now
    await db.commit()
    if row is not None:
        await db.refresh(row)
    return SyncRead(
        day=day,
        reading=BiometricLogRead.model_validate(row) if row is not None else None,
        skipped=reading.skipped,
        last_synced_at=now,
    )


@router.delete("/wearables/connection", status_code=status.HTTP_204_NO_CONTENT)
async def delete_connection(current_user: CurrentUser, db: DbSession) -> Response:
    """Removes the link and asks Google to revoke it. Readings already synced
    stay; the user deletes those with their data."""
    connection = await _connection(db, current_user.id, lock=True)
    if connection is not None:
        try:
            token: str | None = gh.decrypt(connection.refresh_token_enc)
        except gh.HealthError:
            token = None
        await db.delete(connection)
        await db.commit()
        if token and gh.configured():
            await gh.revoke(token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Health Connect and HealthKit (#249) -------------------------------------
# The phone reads the day summaries and posts them here; there's no token to
# keep. Each platform is its own link and its own `source`.

PHONE_NOT_CONNECTED = "Connect this phone's health app first."
PHONE_DAYS_BACK = 30  # how old a day the phone may still send


async def _phone_link(
    db: AsyncSession, user_id: uuid.UUID, platform: str, *, lock: bool = False
) -> PhoneHealthLink | None:
    query = select(PhoneHealthLink).where(
        PhoneHealthLink.user_id == user_id, PhoneHealthLink.platform == platform
    )
    return await db.scalar(query.with_for_update() if lock else query)


async def _phone_read(
    db: AsyncSession, user_id: uuid.UUID, link: PhoneHealthLink | None
) -> PhoneHealthRead:
    if link is None:
        return PhoneHealthRead(connected=False)
    consent = link.ai_consent_at
    return PhoneHealthRead(
        connected=True,
        connected_at=link.connected_at,
        last_synced_at=link.last_synced_at,
        ai_consent_at=consent,
        ai_uses_readings=consent is not None or await has_own_model(db, user_id),
    )


@router.get("/wearables/phone/{platform}", response_model=PhoneHealthRead)
async def get_phone_link(
    platform: PhonePlatform, current_user: CurrentUser, db: DbSession
) -> PhoneHealthRead:
    return await _phone_read(db, current_user.id, await _phone_link(db, current_user.id, platform))


@router.put("/wearables/phone/{platform}", response_model=PhoneHealthRead)
async def connect_phone(
    platform: PhonePlatform, payload: PhoneConnect, current_user: CurrentUser, db: DbSession
) -> PhoneHealthRead:
    """Connects the phone's health app, or changes the AI choice of a link
    that exists. As with Google Health, a new link needs the member to agree
    that the shared AI models may receive the readings, or their own model."""
    now = datetime.now(UTC)
    link = await _phone_link(db, current_user.id, platform, lock=True)
    if link is None:
        if not payload.ai_consent and not await has_own_model(db, current_user.id):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, NEEDS_AI_CHOICE)
        link = PhoneHealthLink(user_id=current_user.id, platform=platform, connected_at=now)
        db.add(link)
    if payload.ai_consent:
        link.ai_consent_at = link.ai_consent_at or now
    else:
        link.ai_consent_at = None
    try:
        await db.commit()
    except IntegrityError as exc:  # the same member connecting twice at once
        await db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Already connecting. Try again.") from exc
    return await _phone_read(db, current_user.id, link)


@router.post("/wearables/phone/{platform}/days", response_model=PhoneSyncRead)
async def save_phone_days(
    platform: PhonePlatform, payload: PhoneDays, current_user: CurrentUser, db: DbSession
) -> PhoneSyncRead:
    """Up to 14 day summaries into one row per local day for this platform: a
    second sync of the same day updates that row instead of adding one."""
    now = datetime.now(UTC)
    days = [entry.day for entry in payload.days]
    if len(set(days)) != len(days):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Each day can be sent once.")
    preferences = await db.scalar(
        select(Profile.notification_preferences).where(Profile.id == current_user.id)
    )
    zone = user_zone(preferences)
    today = gh.local_day(zone, now)
    # A day ahead is allowed: the phone's zone may be ahead of the profile's.
    if any((day - today).days > 1 or (today - day).days > PHONE_DAYS_BACK for day in days):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            f"Days must be within the last {PHONE_DAYS_BACK} days.",
        )

    # Lock the link while writing, so two syncs at once can't both add a row.
    link = await _phone_link(db, current_user.id, platform, lock=True)
    if link is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, PHONE_NOT_CONNECTED)
    saved: list[BiometricLog] = []
    for entry in payload.days:
        values = entry.model_dump(exclude={"day"}, exclude_none=True)
        if not values:
            continue
        start, end = gh.day_bounds(entry.day, zone)
        row = await db.scalar(
            select(BiometricLog)
            .where(
                BiometricLog.user_id == current_user.id,
                BiometricLog.source == platform,
                BiometricLog.logged_at >= start,
                BiometricLog.logged_at < end,
            )
            .order_by(BiometricLog.logged_at.desc())
            .limit(1)
        )
        if row is None:
            row = BiometricLog(user_id=current_user.id, source=platform)
            db.add(row)
        for name, value in values.items():
            setattr(row, name, value)
        # Midday of that day, or now while today is younger than that.
        row.logged_at = min(now, start + timedelta(hours=12))
        saved.append(row)
    link.last_synced_at = now
    await db.commit()
    for row in saved:
        await db.refresh(row)
    saved.sort(key=lambda row: row.logged_at or now)
    return PhoneSyncRead(
        saved=[BiometricLogRead.model_validate(row) for row in saved], last_synced_at=now
    )


@router.delete("/wearables/phone/{platform}", status_code=status.HTTP_204_NO_CONTENT)
async def disconnect_phone(
    platform: PhonePlatform, current_user: CurrentUser, db: DbSession
) -> Response:
    """Stops the sync on the server side. Readings already saved stay; the
    member deletes those with their data. The phone's own permission is
    changed in Health Connect or the Health app."""
    link = await _phone_link(db, current_user.id, platform, lock=True)
    if link is not None:
        await db.delete(link)
        await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)

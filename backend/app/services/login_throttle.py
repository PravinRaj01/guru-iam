"""Login throttling, stored in Postgres.

Vercel functions share no memory between instances, so an in-process counter
can't limit anything. Each attempt is a row in `login_attempts`; a login is
refused while the email has too many recent failures, or the IP too many
recent attempts of any kind.
"""

from datetime import UTC, datetime, timedelta

from fastapi import Request
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.users import LoginAttempt

# Rows older than this are never read again; cleanup removes them.
_KEEP_FOR = timedelta(days=1)


def client_ip(request: Request) -> str:
    """The caller's IP. On Vercel, `x-vercel-forwarded-for` is set by the
    platform and can't be forged by the client; the other headers are
    fallbacks for local runs behind a proxy."""
    for header in ("x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"):
        value = request.headers.get(header)
        if value:
            return value.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


async def is_limited(db: AsyncSession, *, email: str, ip: str) -> bool:
    since = datetime.now(UTC) - timedelta(minutes=settings.login_window_minutes)

    email_failures = await db.scalar(
        select(func.count())
        .select_from(LoginAttempt)
        .where(
            LoginAttempt.email == email,
            LoginAttempt.succeeded.is_(False),
            LoginAttempt.created_at > since,
        )
    )
    if (email_failures or 0) >= settings.login_max_failures_per_email:
        return True

    ip_attempts = await db.scalar(
        select(func.count())
        .select_from(LoginAttempt)
        .where(LoginAttempt.ip == ip, LoginAttempt.created_at > since)
    )
    return (ip_attempts or 0) >= settings.login_max_attempts_per_ip


def record(db: AsyncSession, *, email: str, ip: str, succeeded: bool) -> None:
    """Adds the attempt to the session; the caller commits."""
    db.add(LoginAttempt(email=email, ip=ip, succeeded=succeeded))


async def cleanup(db: AsyncSession, now: datetime | None = None) -> int:
    """Deletes old attempts; the daily /cron/cleanup job calls it and
    commits. Returns how many went."""
    cutoff = (now or datetime.now(UTC)) - _KEEP_FOR
    result = await db.execute(delete(LoginAttempt).where(LoginAttempt.created_at < cutoff))
    return result.rowcount

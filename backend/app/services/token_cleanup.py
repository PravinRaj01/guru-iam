"""Retention for refresh_tokens (#73).

Every refresh rotates the token: the old row is revoked and points at its
replacement through `replaced_by`, so a sign-in becomes a chain of rows
ending in one with `replaced_by` NULL (the newest). The refresh route revokes
all of a user's sessions when a rotated-away token comes back, even an
expired one, and that only works while the old rows exist.

So rows are deleted a whole chain at a time, and only once the chain's
newest token expired more than KEEP_EXPIRED_CHAINS ago. A chain someone is
still refreshing (the user, or an attacker with a stolen token) keeps all of
its rows, and a replayed old token is still caught.
"""

from datetime import datetime, timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

KEEP_EXPIRED_CHAINS = timedelta(days=30)

_DELETE_EXPIRED_CHAINS = text(
    """
    WITH RECURSIVE chain AS (
        SELECT id FROM refresh_tokens
        WHERE replaced_by IS NULL AND expires_at < :cutoff
        UNION
        SELECT older.id FROM refresh_tokens AS older
        JOIN chain ON older.replaced_by = chain.id
    )
    DELETE FROM refresh_tokens WHERE id IN (SELECT id FROM chain)
    """
)


async def cleanup(db: AsyncSession, now: datetime) -> int:
    """Deletes every chain whose newest token expired more than
    KEEP_EXPIRED_CHAINS before `now`. Doesn't commit."""
    result = await db.execute(_DELETE_EXPIRED_CHAINS, {"cutoff": now - KEEP_EXPIRED_CHAINS})
    return result.rowcount

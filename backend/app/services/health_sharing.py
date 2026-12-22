"""Whether Google Health readings may go into an AI prompt (#106).

Readings that came from Google are covered by Google's Limited Use rules, and
the free tiers of the shared models may keep or use what they receive. They go
to a model only when one of these holds:

- the user's own model answers (their data goes nowhere else), or
- the user agreed, on the connection, that the shared models may receive them.

Readings the user typed in are theirs to share and aren't affected. Readings
synced before a disconnect have no connection left to hold a consent, so they
stay out until the user's own model answers.

It's checked from the database rather than the request's own-model setting, so
the scheduled check (which loads each user's model later) gets the same answer.
"""

import uuid

from sqlalchemy import ColumnElement, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ai import UserAIModel
from app.models.wearables import BiometricLog, HealthConnection

GOOGLE_SOURCE = "google_health"


async def has_own_model(db: AsyncSession, user_id: uuid.UUID) -> bool:
    found = await db.scalar(select(UserAIModel.user_id).where(UserAIModel.user_id == user_id))
    return found is not None


async def ai_may_use_google(db: AsyncSession, user_id: uuid.UUID) -> bool:
    consent = await db.scalar(
        select(HealthConnection.ai_consent_at).where(HealthConnection.user_id == user_id)
    )
    return consent is not None or await has_own_model(db, user_id)


async def readings_for_ai(db: AsyncSession, user_id: uuid.UUID) -> ColumnElement[bool]:
    """A filter for BiometricLog queries that feed a model."""
    if await ai_may_use_google(db, user_id):
        return true()
    return BiometricLog.source.is_distinct_from(GOOGLE_SOURCE)

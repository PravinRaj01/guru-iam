"""Whether readings from a device may go into an AI prompt (#106, #249).

Readings that came from Google Health, Health Connect or HealthKit are covered
by those platforms' data rules, and the free tiers of the shared models may
keep or use what they receive. They go to a model only when one of these holds:

- the user's own model answers (their data goes nowhere else), or
- the user agreed, on that connection, that the shared models may receive them:
  `health_connections` for Google, `phone_health_links` for each phone platform.

Readings the user typed in are theirs to share and aren't affected. Readings
synced before a disconnect have no connection left to hold a consent, so they
stay out until the user's own model answers.

It's checked from the database rather than the request's own-model setting, so
the scheduled check (which loads each user's model later) gets the same answer.
"""

import uuid

from sqlalchemy import ColumnElement, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ai import UserAIModel
from app.models.wearables import PHONE_PLATFORMS, BiometricLog, HealthConnection, PhoneHealthLink

GOOGLE_SOURCE = "google_health"
# Every source that needs a consent; each phone platform is its own source.
DEVICE_SOURCES = (GOOGLE_SOURCE, *PHONE_PLATFORMS)


async def has_own_model(db: AsyncSession, user_id: uuid.UUID) -> bool:
    found = await db.scalar(select(UserAIModel.user_id).where(UserAIModel.user_id == user_id))
    return found is not None


async def ai_may_use_google(db: AsyncSession, user_id: uuid.UUID) -> bool:
    consent = await db.scalar(
        select(HealthConnection.ai_consent_at).where(HealthConnection.user_id == user_id)
    )
    return consent is not None or await has_own_model(db, user_id)


async def hidden_sources(db: AsyncSession, user_id: uuid.UUID) -> list[str]:
    """The device sources whose readings stay out of the shared models."""
    if await has_own_model(db, user_id):
        return []
    agreed: set[str] = set()
    google = await db.scalar(
        select(HealthConnection.ai_consent_at).where(HealthConnection.user_id == user_id)
    )
    if google is not None:
        agreed.add(GOOGLE_SOURCE)
    phones = await db.scalars(
        select(PhoneHealthLink.platform).where(
            PhoneHealthLink.user_id == user_id, PhoneHealthLink.ai_consent_at.is_not(None)
        )
    )
    agreed.update(phones)
    return [source for source in DEVICE_SOURCES if source not in agreed]


def shared_filter(hidden: list[str]) -> ColumnElement[bool]:
    """A BiometricLog filter that leaves out the `hidden` sources."""
    if not hidden:
        return true()
    return or_(BiometricLog.source.is_(None), BiometricLog.source.not_in(hidden))


async def readings_for_ai(db: AsyncSession, user_id: uuid.UUID) -> ColumnElement[bool]:
    """A filter for BiometricLog queries that feed a model."""
    return shared_filter(await hidden_sources(db, user_id))

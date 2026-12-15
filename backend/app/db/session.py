"""Async engine and session factory for app traffic (Neon's pooled endpoint).

Neon's pooler runs PgBouncer in transaction mode, which breaks asyncpg's
prepared-statement cache between requests. NullPool plus
`statement_cache_size=0` turns off pooling of connections and of prepared
statements on our side and leaves pooling to Neon.

Alembic doesn't use this module; it connects to `database_url_direct`
(see alembic/env.py).
"""

from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import settings

engine = create_async_engine(
    settings.database_url,
    poolclass=NullPool,
    connect_args={**settings.db_connect_args, "statement_cache_size": 0},
)

SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def get_db() -> AsyncIterator[AsyncSession]:
    """FastAPI dependency. Handlers call `await db.commit()` themselves, so a
    failed commit becomes an error response instead of being swallowed after
    the response was already sent."""
    async with SessionLocal() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise

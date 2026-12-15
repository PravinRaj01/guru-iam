"""Declarative base, constraint naming and shared column helpers.

The naming convention reproduces the names Postgres gave the constraints in
the Supabase database (`<table>_pkey`, `<table>_<cols>_key`,
`<table>_<col>_fkey`), so the baseline matches the real schema. Constraints
that were named by hand there use `conv()` to keep their exact name.
"""

import uuid
from datetime import datetime

from sqlalchemy import MetaData, func, text
from sqlalchemy.dialects.postgresql import TIMESTAMP, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "%(table_name)s_%(column_0_N_name)s_key",
    "ck": "%(table_name)s_%(constraint_name)s_check",
    "fk": "%(table_name)s_%(column_0_name)s_fkey",
    "pk": "%(table_name)s_pkey",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class UUIDPk:
    """`id uuid DEFAULT gen_random_uuid()`, as on every Supabase table."""

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
        sort_order=-1,  # first column, as in the Supabase tables
    )


def created_at_required() -> Mapped[datetime]:
    return mapped_column(TIMESTAMP(timezone=True), nullable=False, server_default=func.now())


def created_at_optional() -> Mapped[datetime | None]:
    return mapped_column(TIMESTAMP(timezone=True), nullable=True, server_default=func.now())


def updated_at_required() -> Mapped[datetime]:
    """Kept current by the `set_updated_at` trigger where the table has one,
    and by the ORM otherwise."""
    return mapped_column(
        TIMESTAMP(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

"""Copy the Supabase backup into the new database (Part 9, #11; MIGRATION_PLAN.md §9).

Source: the downloaded Supabase backup, restored into a throwaway local
Postgres (by default `postgresql://postgres@localhost:55432/postgres`).
Target: DATABASE_URL_DIRECT from the environment or backend/.env, already at
`alembic upgrade head`.

What it copies:
- `auth.users` -> `users`: same ids, emails, the `$2a$` bcrypt hashes (users
  keep their passwords and are rehashed to argon2 on their next login), email
  confirmation, last sign-in and created/updated times.
- Every public table the source and target both have, in foreign-key order,
  with the columns they share. `fitbit_tokens` isn't in the new schema (its
  tokens are dead); tables that are new here (`refresh_tokens`,
  `login_attempts`, `user_ai_models`, `health_connections`) start empty.
- `profiles.background_image_url` is cleared where it points at the
  `backgrounds` bucket, which wasn't carried over (#7).

How:
- Rows move with COPY in text format, so Postgres itself parses every value
  (arrays, jsonb, enums, timestamps) exactly as pg_dump would.
- One transaction on the target. User triggers are disabled for the load and
  re-enabled at the end, so the `updated_at` triggers keep the original times;
  foreign keys stay enforced. Neon doesn't allow `session_replication_role`.
- Row counts are compared per table afterwards; any mismatch fails the run.

Guards:
- Nothing is written unless `--confirm-host` names the target's host, so a
  rehearsal can't land on production by mistake.
- A target table that already has rows stops the run, unless `--replace`
  empties the copied tables first (TRUNCATE ... CASCADE, which also empties
  tables that point at `users`). Use it only on a rehearsal database.
- `--dry-run` reads the source and prints the plan without touching the target.

Usage (from backend/):
    python scripts/copy_supabase_data.py --dry-run
    python scripts/copy_supabase_data.py --confirm-host <target host>
    python scripts/copy_supabase_data.py --confirm-host <target host> --replace

It prints table names and counts only, never row contents.
"""

import argparse
import asyncio
import io
import sys
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import asyncpg  # noqa: E402

from app.core.config import settings  # noqa: E402

DEFAULT_SOURCE = "postgresql://postgres@localhost:55432/postgres"

# Tables in the new schema that have nothing to copy.
NEW_TABLES = {
    "alembic_version",
    "refresh_tokens",
    "login_attempts",
    "user_ai_models",
    "health_connections",
}
# Tables in the backup that the new schema dropped.
DROPPED_TABLES = {"fitbit_tokens"}

# Columns whose value changes on the way: (table, column) -> SQL over the source row.
TRANSFORMS = {
    ("profiles", "background_image_url"): (
        "CASE WHEN background_image_url LIKE '%/backgrounds/%' THEN NULL"
        " ELSE background_image_url END"
    ),
}

USERS_QUERY = """
    SELECT id, email, encrypted_password AS password_hash, email_confirmed_at,
           last_sign_in_at, COALESCE(created_at, now()) AS created_at,
           COALESCE(updated_at, created_at, now()) AS updated_at
    FROM auth.users
"""
USERS_COLUMNS = [
    "id",
    "email",
    "password_hash",
    "email_confirmed_at",
    "last_sign_in_at",
    "created_at",
    "updated_at",
]


@dataclass
class TablePlan:
    table: str
    columns: list[str]
    query: str
    count_query: str
    dropped_columns: list[str]


def quote(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def load_order(tables: set[str], edges: list[tuple[str, str]]) -> list[str]:
    """Tables sorted so each comes after the tables it references.
    `edges` are (table, referenced_table); self-references are ignored."""
    deps = {
        t: {ref for src, ref in edges if src == t and ref != t and ref in tables} for t in tables
    }
    order: list[str] = []
    ready = sorted(t for t, d in deps.items() if not d)
    while ready:
        table = ready.pop(0)
        order.append(table)
        for other, d in deps.items():
            if table in d:
                d.discard(table)
                if not d and other not in order and other not in ready:
                    ready.append(other)
        ready.sort()
    if len(order) != len(tables):
        stuck = sorted(set(tables) - set(order))
        raise SystemExit(f"Foreign-key cycle between: {stuck}")
    return order


def table_query(table: str, columns: list[str]) -> str:
    selected = [
        f"{TRANSFORMS[(table, c)]} AS {quote(c)}" if (table, c) in TRANSFORMS else quote(c)
        for c in columns
    ]
    return f"SELECT {', '.join(selected)} FROM public.{quote(table)}"


async def _columns(conn: asyncpg.Connection, schema: str) -> dict[str, list[str]]:
    rows = await conn.fetch(
        """
        SELECT c.table_name, c.column_name
        FROM information_schema.columns c
        JOIN information_schema.tables t
          ON t.table_schema = c.table_schema AND t.table_name = c.table_name
        WHERE c.table_schema = $1 AND t.table_type = 'BASE TABLE'
        ORDER BY c.table_name, c.ordinal_position
        """,
        schema,
    )
    columns: dict[str, list[str]] = {}
    for row in rows:
        columns.setdefault(row["table_name"], []).append(row["column_name"])
    return columns


async def _fk_edges(conn: asyncpg.Connection) -> list[tuple[str, str]]:
    rows = await conn.fetch(
        """
        SELECT c.conrelid::regclass::text AS tbl, c.confrelid::regclass::text AS ref
        FROM pg_constraint c
        JOIN pg_namespace n ON n.oid = c.connamespace
        WHERE c.contype = 'f' AND n.nspname = 'public'
        """
    )
    return [(r["tbl"].strip('"'), r["ref"].strip('"')) for r in rows]


def plan(
    source_cols: dict[str, list[str]],
    target_cols: dict[str, list[str]],
    edges: list[tuple[str, str]],
) -> tuple[list[TablePlan], list[str]]:
    """The copy plan in load order, and notes about what isn't copied."""
    notes: list[str] = []
    shared = (set(source_cols) & set(target_cols)) - NEW_TABLES
    for table in sorted(set(source_cols) - set(target_cols)):
        reason = "dropped in the new schema" if table in DROPPED_TABLES else "NOT IN THE NEW SCHEMA"
        notes.append(f"not copied: {table} ({reason})")
    for table in sorted(set(target_cols) - set(source_cols) - NEW_TABLES - {"users"}):
        notes.append(f"starts empty: {table} (not in the backup)")

    plans: list[TablePlan] = []
    for table in load_order(shared | {"users"}, edges):
        if table == "users":
            plans.append(
                TablePlan(
                    "users", USERS_COLUMNS, USERS_QUERY, "SELECT count(*) FROM auth.users", []
                )
            )
            continue
        columns = [c for c in target_cols[table] if c in source_cols[table]]
        dropped = [c for c in source_cols[table] if c not in target_cols[table]]
        plans.append(
            TablePlan(
                table,
                columns,
                table_query(table, columns),
                f"SELECT count(*) FROM public.{quote(table)}",
                dropped,
            )
        )
    return plans, notes


def _target_dsn() -> tuple[str, str]:
    dsn = settings.database_url_direct.replace("postgresql+asyncpg://", "postgresql://", 1)
    parts = urlsplit(dsn)
    return dsn, parts.hostname or ""


async def run(args: argparse.Namespace) -> int:
    target_dsn, target_host = _target_dsn()
    source_host = urlsplit(args.source).hostname or ""
    source_port = urlsplit(args.source).port
    if not args.dry_run:
        if args.confirm_host != target_host:
            print(f"Refusing to write: --confirm-host must be the target's host ({target_host!r}).")
            return 2
        if (target_host, urlsplit(target_dsn).port) == (source_host, source_port) and urlsplit(
            target_dsn
        ).path == urlsplit(args.source).path:
            print("Refusing to write: the target is the source.")
            return 2

    source = await asyncpg.connect(args.source)
    target = await asyncpg.connect(target_dsn, **settings.db_connect_args)
    try:
        source_cols = await _columns(source, "public")
        target_cols = await _columns(target, "public")
        if "users" not in target_cols:
            print("The target has no `users` table: run `alembic upgrade head` on it first.")
            return 2
        plans, notes = plan(source_cols, target_cols, await _fk_edges(target))

        expected: dict[str, int] = {}
        print(f"Source: {source_host}:{source_port}  Target: {target_host}")
        print(f"\n{'table':28s} {'rows':>6s}  columns")
        for p in plans:
            expected[p.table] = await source.fetchval(p.count_query)
            extra = f"  (not copied: {', '.join(p.dropped_columns)})" if p.dropped_columns else ""
            print(f"{p.table:28s} {expected[p.table]:6d}  {len(p.columns)}{extra}")
        for note in notes:
            print(note)
        unconfirmed = await source.fetchval(
            "SELECT count(*) FROM auth.users WHERE email_confirmed_at IS NULL"
        )
        print(f"\nUsers without a confirmed email: {unconfirmed} (they can still sign in)")

        if args.dry_run:
            print("\n--dry-run: the target wasn't changed.")
            return 0

        nonempty = []
        for p in plans:
            n = await target.fetchval(f"SELECT count(*) FROM public.{quote(p.table)}")
            if n:
                nonempty.append(f"{p.table} ({n})")
        if nonempty and not args.replace:
            print(f"\nThe target already has rows in: {', '.join(nonempty)}.")
            print("Pass --replace to empty them first (rehearsal databases only).")
            return 2

        async with target.transaction():
            if args.replace:
                names = ", ".join(f"public.{quote(p.table)}" for p in plans)
                await target.execute(f"TRUNCATE {names} CASCADE")
            for p in plans:
                await target.execute(f"ALTER TABLE public.{quote(p.table)} DISABLE TRIGGER USER")
            print()
            for p in plans:
                if not expected[p.table]:
                    continue
                buffer = io.BytesIO()
                await source.copy_from_query(p.query, output=buffer, format="text")
                buffer.seek(0)
                await target.copy_to_table(p.table, source=buffer, columns=p.columns, format="text")
                print(f"copied {p.table}")
            for p in plans:
                await target.execute(f"ALTER TABLE public.{quote(p.table)} ENABLE TRIGGER USER")

        print("\nRow counts (source -> target):")
        mismatches = 0
        for p in plans:
            actual = await target.fetchval(f"SELECT count(*) FROM public.{quote(p.table)}")
            ok = actual == expected[p.table]
            mismatches += not ok
            status = "OK" if ok else "MISMATCH"
            print(f"  {p.table:28s} {expected[p.table]:6d} -> {actual:6d}  {status}")
        bcrypt = await target.fetchval("SELECT count(*) FROM users WHERE password_hash LIKE '$2%'")
        print(f"\nUsers with their Supabase bcrypt hash: {bcrypt} of {expected['users']}")
        if mismatches:
            print(f"\n{mismatches} table(s) don't match. Don't use this copy.")
            return 1
        print("\nAll row counts match.")
        return 0
    finally:
        await source.close()
        await target.close()


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--source", default=DEFAULT_SOURCE, help="the restored backup database")
    parser.add_argument("--confirm-host", default="", help="the target's host, to allow writing")
    parser.add_argument("--replace", action="store_true", help="empty the copied tables first")
    parser.add_argument("--dry-run", action="store_true", help="print the plan; change nothing")
    sys.exit(asyncio.run(run(parser.parse_args())))


if __name__ == "__main__":
    main()

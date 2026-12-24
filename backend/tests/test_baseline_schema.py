"""The baseline migration reproduces the live schema and its behaviour."""

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import run_alembic

# At head: the 25 Supabase tables kept by the port (26 minus fitbit_tokens),
# the two auth tables from the baseline, and login_attempts (0002).
EXPECTED_TABLES = {
    "achievements", "ai_interventions", "ai_observability_logs", "biometric_logs",
    "chat_messages", "check_ins", "community_comments", "community_interactions",
    "community_reactions", "conversations", "coping_activities", "goal_completions",
    "goals", "journal_entries", "motivations", "notification_deliveries",
    "online_members", "profiles", "push_subscriptions", "reflections", "relapses",
    "supporters", "triggers", "user_achievements", "user_roles",
    "users", "refresh_tokens", "login_attempts", "user_ai_models",
    "health_connections", "coping_uses", "notifications", "google_accounts",
    "email_tokens", "push_devices", "push_tickets", "phone_health_links",
    "community_reports", "community_blocks",
}  # fmt: skip


async def _create_user(conn, email: str | None = None) -> uuid.UUID:
    user_id = uuid.uuid4()
    await conn.execute(
        text("INSERT INTO users (id, email, password_hash) VALUES (:id, :email, 'x')"),
        {"id": user_id, "email": email or f"{user_id}@example.com"},
    )
    await conn.execute(
        text("INSERT INTO profiles (id, pseudonym) VALUES (:id, 'Tester')"), {"id": user_id}
    )
    return user_id


def test_models_match_migrations() -> None:
    result = run_alembic("check")
    assert result.returncode == 0, result.stdout + result.stderr


async def test_tables(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        rows = await conn.execute(
            text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
        )
        tables = {r[0] for r in rows} - {"alembic_version"}
    assert tables == EXPECTED_TABLES


async def test_email_is_case_insensitive_and_unique(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        await _create_user(conn, "Someone@Example.com")
        with pytest.raises(IntegrityError):
            await _create_user(conn, "someone@example.com")
        await conn.rollback()


async def test_food_is_not_an_addiction_type(engine: AsyncEngine) -> None:
    # Removed in 0005 (#67).
    async with engine.connect() as conn:
        user_id = await _create_user(conn)
        set_type = text("UPDATE profiles SET addiction_type = :t WHERE id = :id")
        await conn.execute(set_type, {"t": "gaming", "id": user_id})
        with pytest.raises(IntegrityError):
            await conn.execute(set_type, {"t": "food", "id": user_id})
        await conn.rollback()


async def test_has_role(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        user_id = await _create_user(conn)
        await conn.execute(
            text("INSERT INTO user_roles (user_id, role) VALUES (:id, 'admin')"), {"id": user_id}
        )
        is_admin = await conn.scalar(text("SELECT has_role(:id, 'admin')"), {"id": user_id})
        is_mod = await conn.scalar(text("SELECT has_role(:id, 'moderator')"), {"id": user_id})
        await conn.rollback()
    assert is_admin is True
    assert is_mod is False


async def test_online_status_takes_the_user_id(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        before = await conn.scalar(text("SELECT count_online_members()"))
        user_id = await _create_user(conn)
        await conn.execute(text("SELECT update_online_status(:id)"), {"id": user_id})
        await conn.execute(text("SELECT update_online_status(:id)"), {"id": user_id})
        after = await conn.scalar(text("SELECT count_online_members()"))
        await conn.rollback()
    assert after == before + 1


async def test_updated_at_trigger(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        user_id = await _create_user(conn)
        await conn.execute(
            text("UPDATE profiles SET updated_at = now() - interval '1 day' WHERE id = :id"),
            {"id": user_id},
        )
        changed = await conn.scalar(
            text(
                "UPDATE profiles SET pseudonym = 'New' WHERE id = :id "
                "RETURNING updated_at > now() - interval '1 minute'"
            ),
            {"id": user_id},
        )
        await conn.rollback()
    assert changed is True


async def test_public_profiles_hides_private_columns(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_name = 'public_profiles'"
            )
        )
        columns = {r[0] for r in rows}
    assert columns == {
        "id", "pseudonym", "level", "xp", "current_streak", "longest_streak", "created_at"
    }  # fmt: skip


async def test_deleting_a_user_deletes_their_rows(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        user_id = await _create_user(conn)
        await conn.execute(
            text("INSERT INTO check_ins (user_id, mood) VALUES (:id, 'good')"), {"id": user_id}
        )
        await conn.execute(text("DELETE FROM users WHERE id = :id"), {"id": user_id})
        left = await conn.scalar(
            text(
                "SELECT (SELECT count(*) FROM profiles WHERE id = :id)"
                " + (SELECT count(*) FROM check_ins WHERE user_id = :id)"
            ),
            {"id": user_id},
        )
        await conn.rollback()
    assert left == 0


async def test_check_constraints_survive(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        user_id = await _create_user(conn)
        with pytest.raises(IntegrityError):
            await conn.execute(
                text("INSERT INTO check_ins (user_id, mood, urge_intensity) VALUES (:id, 'x', 11)"),
                {"id": user_id},
            )
        await conn.rollback()

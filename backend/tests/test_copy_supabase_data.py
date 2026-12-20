"""scripts/copy_supabase_data.py: the parts that decide what is copied, and in
which order. The copy itself is rehearsed against a restored backup (§9)."""

import argparse
import importlib.util
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "copy_supabase_data.py"
spec = importlib.util.spec_from_file_location("copy_supabase_data", SCRIPT)
copy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(copy)


def test_tables_come_after_the_tables_they_reference() -> None:
    edges = [
        ("profiles", "users"),
        ("chat_messages", "conversations"),
        ("chat_messages", "users"),
        ("conversations", "users"),
        ("refresh_tokens", "refresh_tokens"),  # self-reference: ignored
    ]
    order = copy.load_order(
        {"users", "profiles", "conversations", "chat_messages", "refresh_tokens"}, edges
    )

    assert order.index("users") < order.index("profiles")
    assert order.index("users") < order.index("conversations") < order.index("chat_messages")
    assert set(order) == {"users", "profiles", "conversations", "chat_messages", "refresh_tokens"}


def test_a_foreign_key_cycle_stops_the_run() -> None:
    with pytest.raises(SystemExit, match="cycle"):
        copy.load_order({"a", "b"}, [("a", "b"), ("b", "a")])


def test_plan_maps_users_skips_new_and_dropped_tables_and_keeps_shared_columns() -> None:
    source = {
        "profiles": ["id", "username", "background_image_url", "old_column"],
        "fitbit_tokens": ["id", "user_id", "access_token"],
        "check_ins": ["id", "user_id", "mood"],
    }
    target = {
        "users": ["id", "email", "password_hash"],
        "profiles": ["id", "username", "background_image_url", "new_column"],
        "check_ins": ["id", "user_id", "mood"],
        "refresh_tokens": ["id", "user_id"],
        "health_connections": ["user_id"],
        "alembic_version": ["version_num"],
    }
    edges = [("profiles", "users"), ("check_ins", "users"), ("refresh_tokens", "users")]

    plans, notes = copy.plan(source, target, edges)

    by_table = {p.table: p for p in plans}
    assert list(by_table)[0] == "users"
    assert set(by_table) == {"users", "profiles", "check_ins"}
    assert "FROM auth.users" in by_table["users"].query
    assert "encrypted_password AS password_hash" in by_table["users"].query
    assert by_table["profiles"].columns == ["id", "username", "background_image_url"]
    assert by_table["profiles"].dropped_columns == ["old_column"]
    # The dead `backgrounds` bucket link is cleared on the way.
    assert "'%/backgrounds/%' THEN NULL" in by_table["profiles"].query
    assert notes == ["not copied: fitbit_tokens (dropped in the new schema)"]


def test_a_table_missing_from_the_new_schema_is_flagged() -> None:
    _, notes = copy.plan({"mystery": ["id"]}, {"users": ["id"]}, [])
    assert notes == ["not copied: mystery (NOT IN THE NEW SCHEMA)"]


async def test_nothing_is_written_without_naming_the_target_host(capsys) -> None:
    args = argparse.Namespace(
        source=copy.DEFAULT_SOURCE, confirm_host="somewhere-else", replace=False, dry_run=False
    )

    assert await copy.run(args) == 2
    assert "Refusing to write" in capsys.readouterr().out

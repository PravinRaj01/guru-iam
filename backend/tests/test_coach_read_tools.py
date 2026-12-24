"""Direct tests for the coach's read tools that only the live evals covered
(#287): each reads the right rows, says so when there's nothing, and never
shows one member another member's data."""

import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.services.ai.tools.base import Args, ToolContext
from app.services.ai.tools.data import (
    JournalListArgs,
    PlanArgs,
    TrendArgs,
    analyze_mood_trend,
    fetch_wearable_insights,
    generate_relapse_prevention_plan,
    get_biometric_data,
    get_conversation_context,
    get_recent_journal_entries,
)
from tests.conftest import signup


async def _sql(engine: AsyncEngine, statement: str, **params: object) -> None:
    async with engine.begin() as conn:
        await conn.execute(text(statement), params)


def _ago(**delta: float) -> datetime:
    return datetime.now(UTC) - timedelta(**delta)


async def _run(engine: AsyncEngine, user_id: str, tool: Any, args: Any = None) -> dict:
    async with AsyncSession(engine) as db:
        ctx = ToolContext(db=db, user_id=uuid.UUID(user_id), profile=None, language="en")
        return await tool.handler(ctx, args if args is not None else Args())


async def _two_members(client: httpx.AsyncClient) -> tuple[str, str]:
    return (await signup(client))["user"]["id"], (await signup(client))["user"]["id"]


async def _entry(engine: AsyncEngine, user: str, title: str, content: str, at: datetime) -> None:
    await _sql(
        engine,
        "INSERT INTO journal_entries (id, user_id, title, content, sentiment, created_at) "
        "VALUES (gen_random_uuid(), :user, :title, :content, CAST(:sentiment AS jsonb), :at)",
        user=user,
        title=title,
        content=content,
        sentiment=json.dumps({"label": "positive"}),
        at=at,
    )


async def _reading(
    engine: AsyncEngine,
    user: str,
    *,
    source: str = "manual",
    sleep: float | None = None,
    steps: int | None = None,
    stress: int | None = None,
    heart_rate: int | None = None,
    at: datetime | None = None,
) -> None:
    await _sql(
        engine,
        "INSERT INTO biometric_logs (id, user_id, source, sleep_hours, steps, stress_level, "
        "heart_rate, logged_at) VALUES (gen_random_uuid(), :user, :source, :sleep, :steps, "
        ":stress, :hr, :at)",
        user=user,
        source=source,
        sleep=sleep,
        steps=steps,
        stress=stress,
        hr=heart_rate,
        at=at or _ago(hours=2),
    )


async def _check_in(engine: AsyncEngine, user: str, mood: str, urge: int, at: datetime) -> None:
    await _sql(
        engine,
        "INSERT INTO check_ins (id, user_id, mood, urge_intensity, created_at) "
        "VALUES (gen_random_uuid(), :user, :mood, :urge, :at)",
        user=user,
        mood=mood,
        urge=urge,
        at=at,
    )


# --- journal ------------------------------------------------------------------


async def test_recent_journal_entries_are_the_members_newest(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    alice, bob = await _two_members(client)
    for days, title in ((3, "Hike"), (1, "Work"), (2, "Rain")):
        await _entry(engine, alice, title, "x" * 300, _ago(days=days))
    await _entry(engine, bob, "Bob's secret", "not for Alice", _ago(hours=1))

    found = await _run(engine, alice, get_recent_journal_entries, JournalListArgs(limit=2))

    assert [e["title"] for e in found["entries"]] == ["Work", "Rain"]
    assert len(found["entries"][0]["excerpt"]) <= 201  # clipped, with an ellipsis
    assert found["entries"][0]["sentiment"] == "positive"
    theirs = await _run(engine, bob, get_recent_journal_entries, JournalListArgs())
    assert [e["title"] for e in theirs["entries"]] == ["Bob's secret"]


# --- health readings ----------------------------------------------------------


async def test_biometric_data_averages_the_week_and_flags_short_sleep(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    alice, bob = await _two_members(client)
    await _reading(engine, alice, sleep=5.0, steps=2000, stress=8, heart_rate=70)
    await _reading(engine, alice, sleep=6.0, steps=2500, stress=9, heart_rate=80)
    await _reading(engine, alice, sleep=9.0, at=_ago(days=10))  # older than a week
    # A device reading without the member's consent never reaches the coach (#106)
    await _reading(engine, alice, source="google_health", sleep=12.0, steps=20000)

    mine = await _run(engine, alice, get_biometric_data)

    assert mine["has_data"] is True
    assert mine["readings"] == 2
    assert mine["average_sleep_hours"] == 5.5  # one decimal
    assert mine["average_steps"] == 2250
    assert mine["average_heart_rate_bpm"] == 75
    assert len(mine["observations"]) == 3  # short sleep, high stress, low activity
    assert (await _run(engine, bob, get_biometric_data))["has_data"] is False


async def test_wearable_insights_link_health_to_mood(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    alice, bob = await _two_members(client)
    await _reading(engine, alice, sleep=5.0, stress=8)
    await _check_in(engine, alice, "Struggling", 7, _ago(days=1))
    await _check_in(engine, alice, "Low", 6, _ago(days=2))
    await _check_in(engine, bob, "Great", 1, _ago(days=1))  # Bob's moods aren't Alice's

    mine = await _run(engine, alice, fetch_wearable_insights)

    assert mine["has_data"] is True
    assert mine["check_ins"] == 2
    assert "Short sleep this week came with lower moods." in mine["links_found"]
    assert "High stress came with strong urges." in mine["links_found"]
    assert (await _run(engine, bob, fetch_wearable_insights))["has_data"] is False


async def test_wearable_insights_leave_out_readings_without_consent(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    (alice, _) = await _two_members(client)
    await _reading(engine, alice, source="google_health", sleep=4.0, stress=9)

    assert (await _run(engine, alice, fetch_wearable_insights))["has_data"] is False


# --- earlier conversations ------------------------------------------------------


async def test_conversation_context_is_the_members_own_answered_chats(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    alice, bob = await _two_members(client)
    rows = (
        (alice, "chat-with-ai", "How do I handle Friday nights?", "Plan something early.", None),
        (alice, "chat-with-ai", "Failed one", None, "timeout"),  # no answer: left out
        (alice, "moderate-content", "a post", "allowed", None),  # not a chat
        (bob, "chat-with-ai", "Bob's question", "Bob's answer", None),
    )
    for user, function, asked, answered, error in rows:
        await _sql(
            engine,
            "INSERT INTO ai_observability_logs (id, user_id, function_name, input_summary, "
            "response_summary, error_message) VALUES (gen_random_uuid(), :user, :fn, :asked, "
            ":answered, :error)",
            user=user,
            fn=function,
            asked=asked,
            answered=answered,
            error=error,
        )

    found = (await _run(engine, alice, get_conversation_context))["earlier_exchanges"]

    assert [(e["user_asked"], e["coach_answered"]) for e in found] == [
        ("How do I handle Friday nights?", "Plan something early.")
    ]


# --- mood trend -----------------------------------------------------------------


async def test_mood_trend_finds_the_direction_and_the_hard_weekdays(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    alice, bob = await _two_members(client)
    # Older half low, newer half good: improving
    for days, mood, urge in (
        (12, "Struggling", 8),
        (10, "Low", 7),
        (4, "Good", 3),
        (2, "Great", 1),
    ):
        await _check_in(engine, alice, mood, urge, _ago(days=days))
    await _check_in(engine, alice, "Great", 0, _ago(days=40))  # outside the 14 days
    await _check_in(engine, bob, "Low", 9, _ago(days=1))

    mine = await _run(engine, alice, analyze_mood_trend, TrendArgs(days=14))

    assert mine["has_data"] is True
    assert mine["check_ins"] == 4
    assert mine["trend"] == "improving"
    lowest = _ago(days=12).strftime("%A")
    assert mine["lowest_mood_weekdays"][0] == lowest
    assert (await _run(engine, bob, analyze_mood_trend, TrendArgs()))["has_data"] is False


# --- relapse prevention plan ------------------------------------------------------


async def test_prevention_plan_uses_the_members_own_triggers_and_coping(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    alice, bob = await _two_members(client)
    for trigger in ("stress", "stress", "boredom"):
        await _sql(
            engine,
            "INSERT INTO triggers (id, user_id, trigger_type) VALUES (gen_random_uuid(), :u, :t)",
            u=alice,
            t=trigger,
        )
    await _sql(
        engine,
        "INSERT INTO relapses (id, user_id, relapse_date, triggers) "
        "VALUES (gen_random_uuid(), :u, :at, ARRAY['payday', 'stress'])",
        u=alice,
        at=_ago(days=30),
    )
    for name, helpful, used in (
        ("Walk", True, 5),
        ("Breathing", True, 9),
        ("Scrolling", False, 20),
    ):
        await _sql(
            engine,
            "INSERT INTO coping_activities (id, user_id, activity_name, category, helpful, "
            "times_used) VALUES (gen_random_uuid(), :u, :name, 'physical', :helpful, :used)",
            u=alice,
            name=name,
            helpful=helpful,
            used=used,
        )

    plan = await _run(
        engine, alice, generate_relapse_prevention_plan, PlanArgs(focus_area="payday")
    )
    empty = await _run(engine, bob, generate_relapse_prevention_plan, PlanArgs())

    assert plan["recorded_triggers"] == ["stress", "boredom"]
    assert set(plan["triggers_before_past_relapses"]) == {"payday", "stress"}
    assert plan["coping_that_helped"] == ["Breathing", "Walk"]  # unhelpful ones left out
    assert plan["steps"][0] == "Plan ahead for: payday"
    assert empty["recorded_triggers"] == ["none recorded yet"]
    assert empty["coping_that_helped"] == ["none logged yet"]

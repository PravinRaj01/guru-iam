"""The shared write services (AI_PLAN.md §6.3) that the routes and the AI
coach's tools both call. The routes' own tests cover what they share; these
cover what only the services do, and that they leave committing to the caller."""

import uuid
from collections.abc import AsyncIterator

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models.goals import Achievement, Goal, UserAchievement
from app.models.journal import JournalEntry
from app.models.recovery import CopingActivity
from app.schemas.goals import GoalCreate
from app.schemas.journal import JournalEntryCreate
from app.services import goals as goal_service
from app.services import journal as journal_service
from app.services import recovery as recovery_service
from tests.conftest import bearer, signup

API = "/api/v1"


@pytest.fixture
async def db(engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    async with AsyncSession(engine, expire_on_commit=False) as session:
        yield session


def _id(session: dict) -> uuid.UUID:
    return uuid.UUID(session["user"]["id"])


async def test_check_in_stamps_last_check_in(client: httpx.AsyncClient) -> None:
    me = await signup(client)
    before = (await client.get(f"{API}/profiles/me", headers=bearer(me))).json()
    assert before["last_check_in"] is None

    created = await client.post(f"{API}/check-ins", headers=bearer(me), json={"mood": "good"})

    after = (await client.get(f"{API}/profiles/me", headers=bearer(me))).json()
    assert after["last_check_in"] is not None
    assert after["last_check_in"][:10] == created.json()["created_at"][:10]


async def test_coping_activity_counts_uses_per_user(
    client: httpx.AsyncClient, db: AsyncSession
) -> None:
    alice, bob = _id(await signup(client)), _id(await signup(client))

    await recovery_service.log_coping_activity(
        db, alice, activity_name="Box breathing", category="breathing"
    )
    await recovery_service.log_coping_activity(
        db, bob, activity_name="Box breathing", category="breathing"
    )
    await db.commit()
    again = await recovery_service.log_coping_activity(
        db, alice, activity_name="box BREATHING", category="breathing", helpful=False
    )
    await db.commit()

    assert (again.activity_name, again.times_used, again.helpful) == ("Box breathing", 2, False)
    rows = (await db.scalars(select(CopingActivity).where(CopingActivity.user_id == bob))).all()
    assert [r.times_used for r in rows] == [1]


@pytest.mark.usefixtures("catalogue")
async def test_complete_goal_awards_achievements(
    client: httpx.AsyncClient, db: AsyncSession
) -> None:
    me = _id(await signup(client))
    goal = await goal_service.create_goal(db, me, GoalCreate(title="Run 5k"))
    await db.commit()

    await goal_service.complete_goal(db, goal)
    await db.commit()

    assert (goal.completed, goal.progress) == (True, 100)
    earned = await db.scalars(
        select(Achievement.title)
        .join(UserAchievement, UserAchievement.achievement_id == Achievement.id)
        .where(UserAchievement.user_id == me)
    )
    assert list(earned) == ["Goal Getter"]


async def test_lookups_only_find_the_owners_rows(
    client: httpx.AsyncClient, db: AsyncSession
) -> None:
    alice, bob = _id(await signup(client)), _id(await signup(client))
    goal = await goal_service.create_goal(db, alice, GoalCreate(title="Mine"))
    entry = await journal_service.create_journal_entry(
        db, alice, JournalEntryCreate(content="mine")
    )
    await db.commit()

    assert await goal_service.own_goal(db, alice, goal.id) is goal
    assert await goal_service.own_goal(db, bob, goal.id) is None
    assert await journal_service.own_entry(db, bob, entry.id) is None


async def test_services_leave_committing_to_the_caller(
    client: httpx.AsyncClient, db: AsyncSession
) -> None:
    me = _id(await signup(client))
    await goal_service.create_goal(db, me, GoalCreate(title="Not kept"))
    await journal_service.create_journal_entry(db, me, JournalEntryCreate(content="not kept"))
    await recovery_service.log_coping_activity(db, me, activity_name="Walk", category="physical")

    await db.rollback()

    for model in (Goal, JournalEntry, CopingActivity):
        count = await db.scalar(select(func.count()).select_from(model).where(model.user_id == me))
        assert count == 0, model.__name__

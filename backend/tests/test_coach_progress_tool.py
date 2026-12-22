"""The coach's progress tool sees the rest of the app (#13): achievements,
the last relapse and this week's coping exercises, all the user's own."""

import uuid

import httpx
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.services.ai.tools.base import NoArgs, ToolContext
from app.services.ai.tools.data import get_user_progress
from tests.conftest import bearer, signup

API = "/api/v1"


async def progress(engine: AsyncEngine, user: dict) -> dict:
    async with AsyncSession(engine) as db:
        ctx = ToolContext(db=db, user_id=uuid.UUID(user["user"]["id"]), profile=None, language="en")
        return await get_user_progress.handler(ctx, NoArgs())


async def test_progress_includes_achievements_relapses_and_coping(
    client: httpx.AsyncClient, engine: AsyncEngine, catalogue
) -> None:
    alice, bob = await signup(client), await signup(client)
    me = bearer(alice)
    await client.post(f"{API}/check-ins", headers=me, json={"mood": "Good", "urge_intensity": 2})
    await client.post(f"{API}/relapses", headers=me, json={"relapse_date": "2026-11-02T10:00:00Z"})
    for _ in range(2):
        await client.post(f"{API}/coping-uses", headers=me, json={"tool": "breathing"})

    mine = await progress(engine, alice)
    theirs = await progress(engine, bob)

    assert mine["achievements_earned"] == 1
    assert mine["latest_achievements"] == ["First Step"]
    assert mine["last_relapse"] == "2026-11-02"
    assert mine["coping_exercises_this_week"] == 2
    assert (
        theirs["achievements_earned"],
        theirs["last_relapse"],
        theirs["coping_exercises_this_week"],
    ) == (0, None, 0)

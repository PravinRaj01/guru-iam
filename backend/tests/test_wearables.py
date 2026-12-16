"""/biometric-logs: users only see and add their own readings."""

import uuid

import httpx
import pytest

from tests.conftest import bearer, signup

PATH = "/api/v1/biometric-logs"


async def _log(client: httpx.AsyncClient, session: dict, **fields) -> dict:
    response = await client.post(PATH, headers=bearer(session), json=fields)
    assert response.status_code == 201, response.text
    return response.json()


@pytest.mark.parametrize("method", ["GET", "POST"])
async def test_needs_sign_in(client: httpx.AsyncClient, method: str) -> None:
    assert (await client.request(method, PATH)).status_code == 401


async def test_add_and_list_readings(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    log = await _log(
        client,
        session,
        heart_rate=72,
        sleep_hours=7.5,
        steps=8000,
        stress_level=4,
        blood_oxygen=97.5,
        notes="after a walk",
    )
    # Numbers stay numbers, as PostgREST returned them.
    assert (log["sleep_hours"], log["blood_oxygen"]) == (7.5, 97.5)
    assert log["source"] == "manual"
    assert log["logged_at"] is not None

    listed = (await client.get(PATH, headers=bearer(session))).json()
    assert [r["id"] for r in listed] == [log["id"]]


async def test_order_range_and_limit_use_logged_at(client: httpx.AsyncClient) -> None:
    session = await signup(client)
    await _log(client, session, steps=1, logged_at="2026-12-01T08:00:00Z")
    await _log(client, session, steps=3, logged_at="2026-12-03T08:00:00Z")
    await _log(client, session, steps=2, logged_at="2026-12-02T08:00:00Z")

    def steps(rows: list[dict]) -> list[int]:
        return [r["steps"] for r in rows]

    get = lambda **params: client.get(PATH, headers=bearer(session), params=params)  # noqa: E731
    assert steps((await get()).json()) == [3, 2, 1]
    assert steps((await get(order="asc")).json()) == [1, 2, 3]
    assert steps((await get(limit=1)).json()) == [3]
    assert steps((await get(since="2026-12-02T08:00:00Z")).json()) == [3, 2]
    assert steps((await get(until="2026-12-02T08:00:00Z")).json()) == [2, 1]


async def test_readings_are_private(client: httpx.AsyncClient) -> None:
    alice, bob = await signup(client), await signup(client)
    await _log(client, alice, heart_rate=70)
    assert (await client.get(PATH, headers=bearer(bob))).json() == []


@pytest.mark.parametrize(
    "body",
    [
        {"heart_rate": 5},
        {"sleep_hours": 25},
        {"steps": -1},
        {"stress_level": 0},
        {"stress_level": 11},
        {"blood_oxygen": 101},
        {"source": "fitbit"},
        {"user_id": str(uuid.uuid4())},
    ],
)
async def test_rejects_bad_input(client: httpx.AsyncClient, body: dict) -> None:
    session = await signup(client)
    response = await client.post(PATH, headers=bearer(session), json=body)
    assert response.status_code == 422

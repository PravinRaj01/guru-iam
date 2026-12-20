"""The admin panel's test notification: GET /admin/push/users and
POST /admin/push/test, admins only."""

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.services import push
from tests.conftest import bearer, signup
from tests.push_fakes import API, Browser, FakePushService, subscribe

USERS = f"{API}/admin/push/users"
TEST = f"{API}/admin/push/test"


async def _admin(client: httpx.AsyncClient, engine: AsyncEngine) -> dict:
    admin = await signup(client)
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO user_roles (user_id, role) VALUES (:id, 'admin')"),
            {"id": admin["user"]["id"]},
        )
    return admin


async def _subscriptions(engine: AsyncEngine, user: dict) -> int:
    async with engine.connect() as conn:
        return await conn.scalar(
            text("SELECT count(*) FROM push_subscriptions WHERE user_id = :id"),
            {"id": user["user"]["id"]},
        )


async def test_only_admins(client: httpx.AsyncClient, vapid) -> None:
    member = await signup(client)
    body = {"user_id": member["user"]["id"]}
    assert (await client.get(USERS)).status_code == 401
    assert (await client.post(TEST, json=body)).status_code == 401
    assert (await client.get(USERS, headers=bearer(member))).status_code == 403
    assert (await client.post(TEST, headers=bearer(member), json=body)).status_code == 403


async def test_the_list_shows_who_can_get_a_test_first(
    client: httpx.AsyncClient, engine: AsyncEngine, vapid, service
) -> None:
    admin = await _admin(client, engine)
    on, off = await signup(client), await signup(client)
    await subscribe(client, on, Browser.unique())

    users = (await client.get(USERS, headers=bearer(admin))).json()
    flags = {u["id"]: u["subscribed"] for u in users}
    assert flags[on["user"]["id"]] is True
    assert flags[off["user"]["id"]] is False
    assert set(users[0]) == {"id", "pseudonym", "subscribed"}  # no email
    order = [u["subscribed"] for u in users]
    assert order == sorted(order, reverse=True)


async def test_a_test_reaches_the_users_device(
    client: httpx.AsyncClient, engine: AsyncEngine, vapid, service: FakePushService
) -> None:
    admin = await _admin(client, engine)
    member, browser = await signup(client), Browser.unique()
    await subscribe(client, member, browser)

    response = await client.post(
        TEST, headers=bearer(admin), json={"user_id": member["user"]["id"]}
    )
    assert response.status_code == 200, response.text
    [message] = service.received(browser)
    assert message["title"] == "🧪 Test Notification"
    assert "from the Admin Panel" in message["body"]
    assert message["url"] == "/settings"
    assert message["data"] == {"type": "admin_test"}


async def test_without_a_subscription_its_404(
    client: httpx.AsyncClient, engine: AsyncEngine, vapid, service
) -> None:
    admin = await _admin(client, engine)
    member = await signup(client)
    response = await client.post(
        TEST, headers=bearer(admin), json={"user_id": member["user"]["id"]}
    )
    assert response.status_code == 404
    assert response.json()["detail"] == "That user hasn't turned on notifications."


@pytest.mark.parametrize(("status", "answer", "kept"), [(410, 410, 0), (500, 502, 1)])
async def test_push_service_refusals(
    client: httpx.AsyncClient,
    engine: AsyncEngine,
    vapid,
    service: FakePushService,
    status: int,
    answer: int,
    kept: int,
) -> None:
    """A gone subscription is removed; any other refusal keeps it."""
    admin = await _admin(client, engine)
    member = await signup(client)
    await subscribe(client, member, Browser.unique())
    service.status = status
    response = await client.post(
        TEST, headers=bearer(admin), json={"user_id": member["user"]["id"]}
    )
    assert response.status_code == answer
    assert await _subscriptions(engine, member) == kept


async def test_without_push_keys_its_503(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    admin = await _admin(client, engine)
    response = await client.post(TEST, headers=bearer(admin), json={"user_id": admin["user"]["id"]})
    assert response.status_code == 503


async def test_an_admin_test_respects_the_users_discreet_setting(
    client: httpx.AsyncClient, engine: AsyncEngine, vapid, service: FakePushService
) -> None:
    admin = await _admin(client, engine)
    member, browser = await signup(client), Browser.unique()
    await subscribe(client, member, browser, discreet=True)

    response = await client.post(
        TEST, headers=bearer(admin), json={"user_id": member["user"]["id"]}
    )

    assert response.status_code == 200, response.text
    [message] = service.received(browser)
    assert (message["title"], message["body"]) == (push.DISCREET_TITLE, push.DISCREET_BODY)
    assert message["url"] == "/settings"

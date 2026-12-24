"""#292: a comment on your post or loves on it reach you in the bell and as a
push; loves are grouped so a popular post sends one push a day; nothing for
your own actions, from a blocked member, or with the Community setting off;
and never a name."""

import httpx
import pytest

from app.services import community_notify
from tests.conftest import bearer, unique_email
from tests.expo_fakes import FakeExpo, token

API = "/api/v1"


async def _member(client: httpx.AsyncClient, pseudonym: str) -> dict:
    response = await client.post(
        f"{API}/auth/signup",
        json={"email": unique_email(), "password": "correct-horse", "pseudonym": pseudonym},
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _prefs(client: httpx.AsyncClient, me: dict, **changes) -> None:
    profile = (await client.get(f"{API}/profiles/me", headers=bearer(me))).json()
    prefs = {**(profile["notification_preferences"] or {}), **changes}
    response = await client.patch(
        f"{API}/profiles/me", headers=bearer(me), json={"notification_preferences": prefs}
    )
    assert response.status_code == 200, response.text


async def _author_with_phone(client: httpx.AsyncClient, name: str = "Ana") -> tuple[dict, str]:
    """A member with a phone and discreet notifications off, so pushes show
    their words."""
    me = await _member(client, name)
    phone = token()
    response = await client.post(
        f"{API}/push/devices", headers=bearer(me), json={"token": phone, "platform": "android"}
    )
    assert response.status_code == 204, response.text
    await _prefs(client, me, discreet_notifications=False)
    return me, phone


async def _post(client: httpx.AsyncClient, me: dict, message: str, **extra) -> dict:
    response = await client.post(
        f"{API}/community/posts", headers=bearer(me), json={"message": message, **extra}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _comment(client: httpx.AsyncClient, me: dict, post_id: str, words: str) -> None:
    response = await client.post(
        f"{API}/community/posts/{post_id}/comments", headers=bearer(me), json={"content": words}
    )
    assert response.status_code == 201, response.text


async def _love(client: httpx.AsyncClient, me: dict, post_id: str) -> int:
    response = await client.put(f"{API}/community/posts/{post_id}/love", headers=bearer(me))
    return response.status_code


async def _bell(client: httpx.AsyncClient, me: dict) -> list[dict]:
    response = await client.get(f"{API}/notifications", headers=bearer(me))
    assert response.status_code == 200, response.text
    return response.json()["items"]


async def test_a_comment_reaches_the_author(client: httpx.AsyncClient, expo: FakeExpo) -> None:
    author, phone = await _author_with_phone(client)
    reader = await _member(client, "Ben")
    post = await _post(client, author, "Thirty days today")

    await _comment(client, reader, post["id"], "So proud of you, keep going!")

    [item] = await _bell(client, author)
    assert item["type"] == "community_comment"
    assert item["url"] == f"/community?post={post['id']}"
    assert item["read_at"] is None
    [pushed] = expo.received(phone)
    assert pushed["title"] == "New comment on your post"
    assert pushed["body"] == "So proud of you, keep going!"
    assert "Ben" not in str(pushed) and "Ben" not in str(item)

    # Their own comment tells nobody.
    await _comment(client, author, post["id"], "Thank you all")
    assert len(await _bell(client, author)) == 1
    assert len(expo.received(phone)) == 1


async def test_loves_are_grouped_into_one_push(client: httpx.AsyncClient, expo: FakeExpo) -> None:
    author, phone = await _author_with_phone(client)
    post = await _post(client, author, "A year sober")

    for i in range(3):
        assert await _love(client, await _member(client, f"Fan{i}"), post["id"]) == 204

    [item] = await _bell(client, author)
    assert item["type"] == "community_love"
    assert item["data"]["count"] == 3
    [pushed] = expo.received(phone)
    assert pushed["title"] == "Someone loved your post"

    # Their own love, or loving again, adds nothing.
    assert await _love(client, author, post["id"]) == 204
    assert len(expo.received(phone)) == 1


async def test_a_later_love_brings_the_row_back_unread(client: httpx.AsyncClient) -> None:
    author, _ = await _author_with_phone(client)
    post = await _post(client, author, "Two weeks")
    await _love(client, await _member(client, "Cai"), post["id"])
    response = await client.post(f"{API}/notifications/read", headers=bearer(author), json={})
    assert response.status_code in (200, 204), response.text
    assert (await _bell(client, author))[0]["read_at"] is not None

    await _love(client, await _member(client, "Dee"), post["id"])
    [item] = await _bell(client, author)
    assert item["read_at"] is None
    assert item["data"]["count"] == 2


async def test_anonymous_posts_link_with_names_hidden(
    client: httpx.AsyncClient, expo: FakeExpo
) -> None:
    author, phone = await _author_with_phone(client)
    post = await _post(client, author, "Not ready to say who I am", anonymous=True)
    await _comment(client, await _member(client, "Eli"), post["id"], "You're not alone")

    [item] = await _bell(client, author)
    assert item["url"] == f"/community?post={post['id']}&anonymous=1"
    assert expo.received(phone)[0]["data"]["url"].endswith("&anonymous=1")


async def test_the_community_setting_turns_them_off(
    client: httpx.AsyncClient, expo: FakeExpo
) -> None:
    author, phone = await _author_with_phone(client)
    await _prefs(client, author, community_updates=False)
    post = await _post(client, author, "Quiet please")
    reader = await _member(client, "Fay")
    await _comment(client, reader, post["id"], "Well done")
    await _love(client, reader, post["id"])

    assert await _bell(client, author) == []
    assert expo.received(phone) == []


async def test_blocked_members_cause_nothing(client: httpx.AsyncClient, expo: FakeExpo) -> None:
    author, phone = await _author_with_phone(client)
    other = await _member(client, "Gus")
    post = await _post(client, author, "Mine")
    their_post = await _post(client, other, "Theirs")
    response = await client.post(
        f"{API}/community/blocks", headers=bearer(author), json={"post_id": their_post["id"]}
    )
    assert response.status_code == 204

    assert await _love(client, other, post["id"]) == 404
    assert await _bell(client, author) == []
    assert expo.received(phone) == []


async def test_quiet_hours_keep_the_bell_row_but_not_the_push(
    client: httpx.AsyncClient, expo: FakeExpo, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(community_notify.Preferences, "is_quiet", lambda self, at: True)
    author, phone = await _author_with_phone(client)
    post = await _post(client, author, "Late night post")
    await _comment(client, await _member(client, "Hal"), post["id"], "Sleep well")

    assert len(await _bell(client, author)) == 1
    assert expo.received(phone) == []


async def test_discreet_mode_hides_the_words(client: httpx.AsyncClient, expo: FakeExpo) -> None:
    author, phone = await _author_with_phone(client)
    await _prefs(client, author, discreet_notifications=True)
    post = await _post(client, author, "Day ten")
    await _comment(client, await _member(client, "Ivy"), post["id"], "Private words here")

    [pushed] = expo.received(phone)
    assert "Private words" not in str(pushed)
    assert pushed["title"] == "Reminder"


def test_preview_cuts_at_a_word() -> None:
    long = "word " * 40
    cut = community_notify.preview(long)
    assert cut.endswith("…") and len(cut) <= community_notify.PREVIEW_CHARS + 1
    assert community_notify.preview("  two\n lines ") == "two lines"

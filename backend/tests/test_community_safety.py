"""#289: reports, blocks and the moderator queue. A reader never sees what
they reported or anything from a member on either side of a block; three
members' reports hide a post for everyone but its author until a moderator
restores or removes it; blocking an anonymous writer reveals nobody."""

import uuid

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import bearer, unique_email

API = "/api/v1/community"


async def _member(client: httpx.AsyncClient, pseudonym: str) -> dict:
    response = await client.post(
        "/api/v1/auth/signup",
        json={"email": unique_email(), "password": "correct-horse", "pseudonym": pseudonym},
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _moderator(client: httpx.AsyncClient, engine: AsyncEngine, role: str) -> dict:
    session = await _member(client, role.title())
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO user_roles (user_id, role) VALUES (:id, :role)"),
            {"id": session["user"]["id"], "role": role},
        )
    return session


async def _post(client: httpx.AsyncClient, session: dict, message: str, **extra) -> dict:
    response = await client.post(
        f"{API}/posts", headers=bearer(session), json={"message": message, **extra}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _comment(client: httpx.AsyncClient, session: dict, post_id: str, words: str) -> dict:
    response = await client.post(
        f"{API}/posts/{post_id}/comments", headers=bearer(session), json={"content": words}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _ids(client: httpx.AsyncClient, session: dict) -> set[str]:
    response = await client.get(f"{API}/posts", headers=bearer(session), params={"limit": 100})
    assert response.status_code == 200, response.text
    return {post["id"] for post in response.json()}


async def _comment_ids(client: httpx.AsyncClient, session: dict, post_id: str) -> set[str]:
    response = await client.get(f"{API}/posts/{post_id}/comments", headers=bearer(session))
    assert response.status_code == 200, response.text
    return {comment["id"] for comment in response.json()}


async def _report(
    client: httpx.AsyncClient, session: dict, path: str, reason: str = "harassment", **extra
) -> httpx.Response:
    return await client.post(
        f"{API}/{path}/report", headers=bearer(session), json={"reason": reason, **extra}
    )


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("POST", f"/posts/{uuid.uuid4()}/report"),
        ("POST", f"/comments/{uuid.uuid4()}/report"),
        ("POST", "/blocks"),
        ("GET", "/blocks"),
        ("DELETE", f"/blocks/{uuid.uuid4()}"),
        ("GET", "/moderation/reports"),
        ("POST", f"/moderation/posts/{uuid.uuid4()}/hide"),
        ("DELETE", f"/moderation/posts/{uuid.uuid4()}"),
    ],
)
async def test_safety_routes_need_sign_in(
    client: httpx.AsyncClient, method: str, path: str
) -> None:
    response = await client.request(method, f"{API}{path}")
    assert response.status_code == 401


async def test_a_report_hides_the_post_from_the_reporter_only(client: httpx.AsyncClient) -> None:
    author, reporter, other = [await _member(client, n) for n in ("Ana", "Ben", "Cai")]
    post = await _post(client, author, "Thirty days today")

    response = await _report(client, reporter, f"posts/{post['id']}", details="  mean  ")
    assert response.status_code == 204
    assert post["id"] not in await _ids(client, reporter)
    assert post["id"] in await _ids(client, other)
    assert post["id"] in await _ids(client, author)
    # Gone for the reporter everywhere, not just in the feed.
    gone = await client.put(f"{API}/posts/{post['id']}/love", headers=bearer(reporter))
    assert gone.status_code == 404
    again = await _report(client, reporter, f"posts/{post['id']}")
    assert again.status_code == 404


async def test_three_reports_hide_a_post_for_everyone_but_its_author(
    client: httpx.AsyncClient,
) -> None:
    author = await _member(client, "Dee")
    readers = [await _member(client, f"Reader{i}") for i in range(4)]
    post = await _post(client, author, "Day one again")

    for reader in readers[:2]:
        assert (await _report(client, reader, f"posts/{post['id']}", "spam")).status_code == 204
    assert post["id"] in await _ids(client, readers[3])

    assert (await _report(client, readers[2], f"posts/{post['id']}")).status_code == 204
    assert post["id"] not in await _ids(client, readers[3])
    assert post["id"] in await _ids(client, author)

    async def new_posts(session: dict) -> int:
        params = {"since": "2000-01-01T00:00:00Z"}
        response = await client.get(f"{API}/posts/new", headers=bearer(session), params=params)
        return response.json()["count"]

    assert await new_posts(author) - await new_posts(readers[3]) == 1


async def test_reports_are_checked(client: httpx.AsyncClient) -> None:
    author, reader = await _member(client, "Eli"), await _member(client, "Fay")
    post = await _post(client, author, "Hello all")

    own = await _report(client, author, f"posts/{post['id']}")
    assert own.status_code == 422
    bad_reason = await _report(client, reader, f"posts/{post['id']}", "boring")
    assert bad_reason.status_code == 422
    too_long = await _report(client, reader, f"posts/{post['id']}", details="x" * 301)
    assert too_long.status_code == 422
    missing = await _report(client, reader, f"posts/{uuid.uuid4()}")
    assert missing.status_code == 404


async def test_reporting_a_comment(client: httpx.AsyncClient) -> None:
    author, writer, reporter, other = [
        await _member(client, n) for n in ("Gus", "Hal", "Ivy", "Jo")
    ]
    post = await _post(client, author, "A hard week")
    comment = await _comment(client, writer, post["id"], "Nobody cares")

    own = await _report(client, writer, f"comments/{comment['id']}")
    assert own.status_code == 422
    assert (await _report(client, reporter, f"comments/{comment['id']}")).status_code == 204
    assert comment["id"] not in await _comment_ids(client, reporter, post["id"])
    assert comment["id"] in await _comment_ids(client, other, post["id"])
    assert comment["id"] in await _comment_ids(client, writer, post["id"])


async def test_a_block_works_both_ways(client: httpx.AsyncClient) -> None:
    me, them, other = [await _member(client, n) for n in ("Kim", "Lou", "Max")]
    my_post = await _post(client, me, "My week")
    their_post = await _post(client, them, "Their week")
    other_post = await _post(client, other, "Someone else")
    their_comment = await _comment(client, them, other_post["id"], "Keep going")

    response = await client.post(
        f"{API}/blocks", headers=bearer(me), json={"post_id": their_post["id"]}
    )
    assert response.status_code == 204

    assert their_post["id"] not in await _ids(client, me)
    assert my_post["id"] not in await _ids(client, them)
    assert their_comment["id"] not in await _comment_ids(client, me, other_post["id"])
    assert their_post["id"] in await _ids(client, other)
    blocked_love = await client.put(f"{API}/posts/{my_post['id']}/love", headers=bearer(them))
    assert blocked_love.status_code == 404
    blocked_reply = await client.post(
        f"{API}/posts/{my_post['id']}/comments", headers=bearer(them), json={"content": "Hi"}
    )
    assert blocked_reply.status_code == 404

    blocks = (await client.get(f"{API}/blocks", headers=bearer(me))).json()
    assert [b["pseudonym"] for b in blocks] == ["Lou"]
    # Nobody else can see or lift my blocks.
    assert (await client.get(f"{API}/blocks", headers=bearer(them))).json() == []
    lifted = await client.delete(f"{API}/blocks/{blocks[0]['id']}", headers=bearer(them))
    assert lifted.status_code == 404

    lifted = await client.delete(f"{API}/blocks/{blocks[0]['id']}", headers=bearer(me))
    assert lifted.status_code == 204
    assert their_post["id"] in await _ids(client, me)
    assert my_post["id"] in await _ids(client, them)


async def test_blocking_an_anonymous_writer_reveals_nobody(client: httpx.AsyncClient) -> None:
    me, them = await _member(client, "Ned"), await _member(client, "Oli")
    hidden = await _post(client, them, "Not ready to say who I am", anonymous=True)
    named = await _post(client, them, "Signed post")

    response = await client.post(
        f"{API}/blocks", headers=bearer(me), json={"post_id": hidden["id"]}
    )
    assert response.status_code == 204
    blocks = (await client.get(f"{API}/blocks", headers=bearer(me))).json()
    assert [b["pseudonym"] for b in blocks] == [None]
    assert named["id"] not in await _ids(client, me)

    # A reply under an anonymous post shows no name, so neither does its block.
    reader = await _member(client, "Uma")
    reply = await _comment(client, them, hidden["id"], "Thanks, everyone")
    response = await client.post(
        f"{API}/blocks", headers=bearer(reader), json={"comment_id": reply["id"]}
    )
    assert response.status_code == 204
    blocks_of_reader = (await client.get(f"{API}/blocks", headers=bearer(reader))).json()
    assert [b["pseudonym"] for b in blocks_of_reader] == [None]

    # Blocked again from something signed, the list may show the name.
    await client.delete(f"{API}/blocks/{blocks[0]['id']}", headers=bearer(me))
    await client.post(f"{API}/blocks", headers=bearer(me), json={"post_id": hidden["id"]})
    await client.post(f"{API}/blocks", headers=bearer(me), json={"post_id": named["id"]})
    blocks = (await client.get(f"{API}/blocks", headers=bearer(me))).json()
    assert [b["pseudonym"] for b in blocks] == [None]


async def test_blocks_are_checked(client: httpx.AsyncClient) -> None:
    me, them = await _member(client, "Pat"), await _member(client, "Quin")
    mine = await _post(client, me, "Mine")
    theirs = await _post(client, them, "Theirs")
    comment = await _comment(client, me, theirs["id"], "Nice")

    for body in ({"post_id": mine["id"]}, {"comment_id": comment["id"]}):
        response = await client.post(f"{API}/blocks", headers=bearer(me), json=body)
        assert response.status_code == 422
    for body in ({}, {"post_id": theirs["id"], "comment_id": comment["id"]}):
        response = await client.post(f"{API}/blocks", headers=bearer(me), json=body)
        assert response.status_code == 422
    missing = await client.post(
        f"{API}/blocks", headers=bearer(me), json={"post_id": str(uuid.uuid4())}
    )
    assert missing.status_code == 404
    by_comment = await client.post(
        f"{API}/blocks", headers=bearer(them), json={"comment_id": comment["id"]}
    )
    assert by_comment.status_code == 204
    assert [
        b["pseudonym"] for b in (await client.get(f"{API}/blocks", headers=bearer(them))).json()
    ] == ["Pat"]


async def test_only_moderators_and_admins_see_the_queue(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    member = await _member(client, "Ray")
    post = await _post(client, member, "Hi")
    assert (
        await client.get(f"{API}/moderation/reports", headers=bearer(member))
    ).status_code == 403
    hide = await client.post(f"{API}/moderation/posts/{post['id']}/hide", headers=bearer(member))
    assert hide.status_code == 403
    remove = await client.delete(f"{API}/moderation/posts/{post['id']}", headers=bearer(member))
    assert remove.status_code == 403
    for role in ("moderator", "admin"):
        staff = await _moderator(client, engine, role)
        response = await client.get(f"{API}/moderation/reports", headers=bearer(staff))
        assert response.status_code == 200


async def test_the_queue_groups_reports_and_moderators_act(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    author = await _member(client, "Sam")
    readers = [await _member(client, f"Watcher{i}") for i in range(3)]
    moderator = await _moderator(client, engine, "moderator")
    post = await _post(client, author, "Say it under no name", anonymous=True)
    other = await _post(client, author, "Signed one")
    comment = await _comment(client, author, other["id"], "A comment")
    reply = await _comment(client, author, post["id"], "My own reply")

    await _report(client, readers[0], f"posts/{post['id']}", "spam", details="ads")
    await _report(client, readers[1], f"posts/{post['id']}", "spam")
    await _report(client, readers[2], f"posts/{post['id']}", "unsafe")
    await _report(client, readers[0], f"comments/{comment['id']}", "other")
    await _report(client, readers[1], f"comments/{reply['id']}", "other")
    ours = {post["id"], comment["id"]}

    async def queue_now() -> list[dict]:
        response = await client.get(f"{API}/moderation/reports", headers=bearer(moderator))
        return [item for item in response.json() if item["id"] in ours]

    queue = await queue_now()
    assert [(item["kind"], item["id"]) for item in queue] == [
        ("post", post["id"]),
        ("comment", comment["id"]),
    ]
    first = queue[0]
    assert first["report_count"] == 3
    assert first["reasons"] == {"spam": 2, "unsafe": 1}
    assert first["details"] == ["ads"]
    assert first["author"] is None and first["anonymous"] is True
    assert first["hidden_at"] is not None
    assert queue[1]["author"] == "Sam"
    response = await client.get(f"{API}/moderation/reports", headers=bearer(moderator))
    reply_entry = next(item for item in response.json() if item["id"] == reply["id"])
    assert reply_entry["author"] is None and reply_entry["anonymous"] is True

    # Restore: visible again (except to those who reported it) and out of the queue.
    restore = await client.post(
        f"{API}/moderation/posts/{post['id']}/restore", headers=bearer(moderator)
    )
    assert restore.status_code == 204
    bystander = await _member(client, "Tia")
    assert post["id"] in await _ids(client, bystander)
    queue = await queue_now()
    assert [item["id"] for item in queue] == [comment["id"]]

    # Hide: gone for everyone but the author, and out of the queue.
    hide = await client.post(
        f"{API}/moderation/comments/{comment['id']}/hide", headers=bearer(moderator)
    )
    assert hide.status_code == 204
    assert comment["id"] not in await _comment_ids(client, bystander, other["id"])
    assert comment["id"] in await _comment_ids(client, author, other["id"])
    assert await queue_now() == []

    remove = await client.delete(f"{API}/moderation/posts/{post['id']}", headers=bearer(moderator))
    assert remove.status_code == 204
    assert post["id"] not in await _ids(client, author)
    missing = await client.delete(f"{API}/moderation/posts/{post['id']}", headers=bearer(moderator))
    assert missing.status_code == 404

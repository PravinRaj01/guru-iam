"""/community: everyone signed in reads the feed, only authors change their
own posts and comments, content is moderated on the server, and anonymous
posts don't carry their author."""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.api.routers.community import clear_stats_cache
from app.services.moderation import (
    CAPS_REASON,
    EMPTY_REASON,
    NEGATIVE_REASON,
    SPAM_REASON,
    moderation_problem,
)
from tests.conftest import bearer, unique_email

API = "/api/v1/community"


async def _member(client: httpx.AsyncClient, pseudonym: str) -> dict:
    response = await client.post(
        "/api/v1/auth/signup",
        json={"email": unique_email(), "password": "correct-horse", "pseudonym": pseudonym},
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _post(client: httpx.AsyncClient, session: dict, message: str, **extra) -> dict:
    response = await client.post(
        f"{API}/posts", headers=bearer(session), json={"message": message, **extra}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _feed(client: httpx.AsyncClient, session: dict, **params) -> list[dict]:
    response = await client.get(f"{API}/posts", headers=bearer(session), params=params)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/posts"),
        ("POST", "/posts"),
        ("PATCH", f"/posts/{uuid.uuid4()}"),
        ("DELETE", f"/posts/{uuid.uuid4()}"),
        ("PUT", f"/posts/{uuid.uuid4()}/love"),
        ("DELETE", f"/posts/{uuid.uuid4()}/love"),
        ("GET", f"/posts/{uuid.uuid4()}/comments"),
        ("POST", f"/posts/{uuid.uuid4()}/comments"),
        ("DELETE", f"/comments/{uuid.uuid4()}"),
        ("POST", "/heartbeat"),
        ("GET", "/stats"),
    ],
)
async def test_community_needs_sign_in(client: httpx.AsyncClient, method: str, path: str) -> None:
    assert (await client.request(method, f"{API}{path}")).status_code == 401


async def test_everyone_sees_posts_with_author_and_counts(client: httpx.AsyncClient) -> None:
    alice, bob = await _member(client, "Alice"), await _member(client, "Bob")
    post = await _post(client, alice, "30 days sober today")
    assert post["is_mine"] is True
    assert post["public_profiles"] == {"pseudonym": "Alice", "level": 1, "xp": 0}
    assert "user_id" not in post

    seen_by_bob = [p for p in await _feed(client, bob) if p["id"] == post["id"]][0]
    assert seen_by_bob["is_mine"] is False
    assert seen_by_bob["public_profiles"]["pseudonym"] == "Alice"
    assert (seen_by_bob["love_count"], seen_by_bob["comment_count"]) == (0, 0)
    assert seen_by_bob["loved_by_me"] is False


async def test_anonymous_posts_hide_their_author(client: httpx.AsyncClient) -> None:
    alice, bob = await _member(client, "Alice"), await _member(client, "Bob")
    post = await _post(client, alice, "A quiet week", anonymous=True)
    assert post["public_profiles"] is None
    assert post["is_mine"] is True

    seen_by_bob = [p for p in await _feed(client, bob) if p["id"] == post["id"]][0]
    assert seen_by_bob["public_profiles"] is None
    assert seen_by_bob["is_mine"] is False


async def test_replies_under_anonymous_posts_carry_no_names(client: httpx.AsyncClient) -> None:
    """#297: the author's own reply would otherwise give the post away."""
    alice, bob = await _member(client, "Alice"), await _member(client, "Bob")
    hidden = await _post(client, alice, "A quiet week", anonymous=True)
    signed = await _post(client, alice, "A good week")

    async def reply(session: dict, post: dict, words: str) -> dict:
        url = f"{API}/posts/{post['id']}/comments"
        response = await client.post(url, json={"content": words}, headers=bearer(session))
        assert response.status_code == 201
        return response.json()

    async def thread(session: dict, post: dict) -> list[dict]:
        url = f"{API}/posts/{post['id']}/comments"
        response = await client.get(url, headers=bearer(session))
        assert response.status_code == 200
        return response.json()

    created = await reply(alice, hidden, "Thank you all")
    assert created["public_profiles"] is None and created["is_mine"] is True
    await reply(bob, hidden, "Proud of you")
    await reply(bob, signed, "Proud of you too")

    seen_by_bob = await thread(bob, hidden)
    assert [c["public_profiles"] for c in seen_by_bob] == [None, None]
    assert [c["is_mine"] for c in seen_by_bob] == [False, True]
    assert [c["is_mine"] for c in await thread(alice, hidden)] == [True, False]

    # A signed post's replies keep their names.
    assert (await thread(alice, signed))[0]["public_profiles"] == {"pseudonym": "Bob"}


async def test_loves_are_one_per_user_and_counted(client: httpx.AsyncClient) -> None:
    alice, bob = await _member(client, "Alice"), await _member(client, "Bob")
    post = await _post(client, alice, "Seven days")
    love = f"{API}/posts/{post['id']}/love"

    assert (await client.put(love, headers=bearer(bob))).status_code == 204
    assert (await client.put(love, headers=bearer(bob))).status_code == 204
    assert (await client.put(love, headers=bearer(alice))).status_code == 204

    seen = {p["id"]: p for p in await _feed(client, bob)}[post["id"]]
    assert (seen["love_count"], seen["loved_by_me"]) == (2, True)

    assert (await client.delete(love, headers=bearer(bob))).status_code == 204
    seen = {p["id"]: p for p in await _feed(client, bob)}[post["id"]]
    assert (seen["love_count"], seen["loved_by_me"]) == (1, False)

    missing = await client.put(f"{API}/posts/{uuid.uuid4()}/love", headers=bearer(bob))
    assert missing.status_code == 404


async def test_comments(client: httpx.AsyncClient) -> None:
    alice, bob = await _member(client, "Alice"), await _member(client, "Bob")
    post = await _post(client, alice, "One year")
    comments = f"{API}/posts/{post['id']}/comments"

    added = await client.post(comments, headers=bearer(bob), json={"content": "Proud of you"})
    assert added.status_code == 201, added.text
    comment = added.json()
    assert comment["public_profiles"] == {"pseudonym": "Bob"}
    assert comment["is_mine"] is True
    assert "user_id" not in comment

    listed = (await client.get(comments, headers=bearer(alice))).json()
    assert [(c["content"], c["is_mine"]) for c in listed] == [("Proud of you", False)]
    assert {p["id"]: p for p in await _feed(client, alice)}[post["id"]]["comment_count"] == 1

    path = f"{API}/comments/{comment['id']}"
    assert (await client.delete(path, headers=bearer(alice))).status_code == 404
    assert (await client.delete(path, headers=bearer(bob))).status_code == 204
    assert (await client.get(comments, headers=bearer(alice))).json() == []


async def test_only_the_author_edits_or_deletes_a_post(client: httpx.AsyncClient) -> None:
    alice, bob = await _member(client, "Alice"), await _member(client, "Bob")
    post = await _post(client, alice, "First milestone")
    path = f"{API}/posts/{post['id']}"

    assert (
        await client.patch(path, headers=bearer(bob), json={"message": "hijacked"})
    ).status_code == 404
    assert (await client.delete(path, headers=bearer(bob))).status_code == 404

    edited = await client.patch(path, headers=bearer(alice), json={"message": "Edited milestone"})
    assert edited.json()["message"] == "Edited milestone"

    await client.put(f"{path}/love", headers=bearer(bob))
    await client.post(f"{path}/comments", headers=bearer(bob), json={"content": "Nice"})
    assert (await client.delete(path, headers=bearer(alice))).status_code == 204
    assert all(p["id"] != post["id"] for p in await _feed(client, bob))


async def test_feed_filters_and_sorts(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    alice, bob = await _member(client, "Alice"), await _member(client, "Bob")
    old = await _post(client, alice, "Old milestone")
    loved = await _post(client, bob, "Loved milestone")
    talked = await _post(client, bob, "Talked-about milestone")
    share = await _post(client, alice, "Alice reached 10 days", type="milestone_share")
    goal = await _post(client, bob, "Finished: walk every morning", type="goal_completed")
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE community_interactions SET created_at = :t WHERE id = :id"),
            {"t": datetime.now(UTC) - timedelta(days=10), "id": old["id"]},
        )
    for session in (alice, bob):
        await client.put(f"{API}/posts/{loved['id']}/love", headers=bearer(session))
    await client.post(
        f"{API}/posts/{talked['id']}/comments", headers=bearer(alice), json={"content": "Yes!"}
    )

    def ids(rows: list[dict]) -> list[str]:
        mine = {old["id"], loved["id"], talked["id"], share["id"], goal["id"]}
        return [r["id"] for r in rows if r["id"] in mine]

    milestones = await _feed(client, alice, type="milestone")
    assert ids(milestones) == [talked["id"], loved["id"], old["id"]]
    assert ids(await _feed(client, alice, type="milestone", sort="loves"))[0] == loved["id"]
    assert ids(await _feed(client, alice, type="milestone", sort="comments"))[0] == talked["id"]
    assert ids(await _feed(client, alice, mine=True)) == [share["id"], old["id"]]
    # The feed asks for both kinds of celebration at once (#185).
    both = await _feed(client, alice, type=["milestone", "goal_completed"])
    assert ids(both) == [goal["id"], talked["id"], loved["id"], old["id"]]
    assert both[0]["type"] == "goal_completed"
    week_ago = (datetime.now(UTC) - timedelta(days=7)).isoformat()
    assert old["id"] not in ids(await _feed(client, alice, since=week_ago))
    assert len(await _feed(client, alice, limit=1)) == 1


@pytest.mark.parametrize(
    "body",
    [
        {"message": ""},
        {"message": "x" * 501},
        {"message": "ok", "type": "announcement"},
        {"message": "ok", "user_id": str(uuid.uuid4())},
    ],
)
async def test_create_post_rejects_bad_input(client: httpx.AsyncClient, body: dict) -> None:
    session = await _member(client, "Alice")
    response = await client.post(f"{API}/posts", headers=bearer(session), json=body)
    assert response.status_code == 422


async def test_moderation_runs_on_the_server(client: httpx.AsyncClient) -> None:
    alice = await _member(client, "Alice")
    post = await _post(client, alice, "Ten days")

    refused = await client.post(
        f"{API}/posts", headers=bearer(alice), json={"message": "subscribe to my channel"}
    )
    assert (refused.status_code, refused.json()["detail"]) == (422, SPAM_REASON)

    edit = await client.patch(
        f"{API}/posts/{post['id']}", headers=bearer(alice), json={"message": "you idiot"}
    )
    assert (edit.status_code, edit.json()["detail"]) == (422, NEGATIVE_REASON)

    comment = await client.post(
        f"{API}/posts/{post['id']}/comments",
        headers=bearer(alice),
        json={"content": "visit https://example.com"},
    )
    assert (comment.status_code, comment.json()["detail"]) == (422, SPAM_REASON)

    assert [p["message"] for p in await _feed(client, alice, mine=True)] == ["Ten days"]


@pytest.mark.parametrize(
    ("text_", "reason"),
    [
        ("Thirty days and feeling hopeful", None),
        ("Hello everyone, one week today", None),  # "hell" only as a whole word
        ("   ", EMPTY_REASON),
        ("what the f*ck", NEGATIVE_REASON),
        ("sooooooooo good", SPAM_REASON),
        ("Click here", SPAM_REASON),
        # #288: how members feel about themselves gets through...
        ("I feel hopeless today", None),
        ("I was such a failure and I felt worthless", None),
        ("Last year I wanted to die", None),
        ("This week has been hell", None),
        ("You are not a failure, keep going", None),
        ("Don't ever think you are worthless", None),
        ("I used to buy beer every night", None),
        ("Saya rasa tak guna hari ini", None),
        ("yaaaay", None),
        # ...words aimed at someone else don't.
        ("you are worthless", NEGATIVE_REASON),
        ("You're such a loser", NEGATIVE_REASON),
        ("u r pathetic", NEGATIVE_REASON),
        ("just kill yourself", NEGATIVE_REASON),
        ("kys", NEGATIVE_REASON),
        ("go die", NEGATIVE_REASON),
        ("I hate you", NEGATIVE_REASON),
        ("kau ni bodoh", NEGATIVE_REASON),
        ("pergi mati", NEGATIVE_REASON),
        ("I MADE IT THROUGH THE WHOLE MONTH", CAPS_REASON),
        ("OK GO", None),  # short shouting is fine
    ],
)
def test_moderation_rules(text_: str, reason: str | None) -> None:
    assert moderation_problem(text_) == reason


@pytest.mark.parametrize(
    "text_",
    ["I don't want to live anymore, I want to die", "Saya rasa nak bunuh diri"],
)
async def test_crisis_words_pause_for_the_helplines(client: httpx.AsyncClient, text_: str) -> None:
    """#288: not refused, not posted silently: 409 with the helplines first,
    then posted when the writer still wants to."""
    alice = await _member(client, "Alice")
    post = await _post(client, alice, "Ten days")
    head = bearer(alice)

    paused = [
        await client.post(f"{API}/posts", headers=head, json={"message": text_}),
        await client.patch(f"{API}/posts/{post['id']}", headers=head, json={"message": text_}),
        await client.post(
            f"{API}/posts/{post['id']}/comments", headers=head, json={"content": text_}
        ),
    ]
    for response in paused:
        assert response.status_code == 409
        assert response.json()["detail"]["code"] == "crisis"
    assert [p["message"] for p in await _feed(client, alice, mine=True)] == ["Ten days"]

    posted = await client.post(
        f"{API}/posts", headers=head, json={"message": text_, "crisis_ok": True}
    )
    edited = await client.patch(
        f"{API}/posts/{post['id']}", headers=head, json={"message": text_, "crisis_ok": True}
    )
    comment = await client.post(
        f"{API}/posts/{post['id']}/comments",
        headers=head,
        json={"content": text_, "crisis_ok": True},
    )
    assert (posted.status_code, edited.status_code, comment.status_code) == (201, 200, 201)


async def test_feed_pages_follow_on_in_every_order(client: httpx.AsyncClient) -> None:
    """#290: `after` the last post of a page gives the next one, with nothing
    repeated or skipped, newest first and in the popular orders."""
    alice, bob = await _member(client, "Alice"), await _member(client, "Bob")
    posts = [await _post(client, alice, f"Day {n}") for n in range(5)]
    # Loves: Day 1 twice, Day 3 once; comments: Day 4 once
    for session, n in ((alice, 1), (bob, 1), (bob, 3)):
        await client.put(f"{API}/posts/{posts[n]['id']}/love", headers=bearer(session))
    await client.post(
        f"{API}/posts/{posts[4]['id']}/comments", headers=bearer(bob), json={"content": "Yes!"}
    )

    async def pages(**params) -> list[list[str]]:
        found, after = [], None
        while True:
            page = await _feed(
                client, alice, mine=True, limit=2, **params, **({"after": after} if after else {})
            )
            if not page:
                return found
            found.append([p["message"] for p in page])
            after = page[-1]["id"]

    assert await pages() == [["Day 4", "Day 3"], ["Day 2", "Day 1"], ["Day 0"]]
    assert await pages(sort="loves") == [["Day 1", "Day 3"], ["Day 4", "Day 2"], ["Day 0"]]
    assert await pages(sort="comments") == [["Day 4", "Day 3"], ["Day 2", "Day 1"], ["Day 0"]]

    gone = await client.get(
        f"{API}/posts", headers=bearer(alice), params={"after": str(uuid.uuid4())}
    )
    assert gone.status_code == 404


async def test_counts_stay_in_step_with_loves_and_comments(client: httpx.AsyncClient) -> None:
    """#291: the stored counts follow every love, unlove, comment and delete."""
    alice, bob = await _member(client, "Alice"), await _member(client, "Bob")
    post = await _post(client, alice, "One month")
    head = bearer(bob)

    await client.put(f"{API}/posts/{post['id']}/love", headers=head)
    await client.put(f"{API}/posts/{post['id']}/love", headers=head)  # still one
    comment = (
        await client.post(
            f"{API}/posts/{post['id']}/comments", headers=head, json={"content": "Hi"}
        )
    ).json()
    await client.post(f"{API}/posts/{post['id']}/comments", headers=head, json={"content": "Wow"})
    [mine] = await _feed(client, alice, mine=True)
    assert (mine["love_count"], mine["comment_count"]) == (1, 2)

    await client.delete(f"{API}/posts/{post['id']}/love", headers=head)
    await client.delete(f"{API}/comments/{comment['id']}", headers=head)
    [mine] = await _feed(client, alice, mine=True)
    assert (mine["love_count"], mine["comment_count"]) == (0, 1)


async def test_new_post_count_since_the_newest_seen(client: httpx.AsyncClient) -> None:
    """#291: the open feed asks how many posts are newer than its top one."""
    alice = await _member(client, "Alice")
    seen = await _post(client, alice, "Seen")

    async def new(**params) -> int:
        response = await client.get(
            f"{API}/posts/new",
            headers=bearer(alice),
            params={"since": seen["created_at"], **params},
        )
        assert response.status_code == 200, response.text
        return response.json()["count"]

    assert await new() == 0
    await _post(client, alice, "Fresh")
    await _post(client, alice, "Shared goal", type="goal_completed")
    assert await new() == 2
    assert await new(type="goal_completed") == 1


async def test_stats_and_heartbeat(client: httpx.AsyncClient) -> None:
    alice, bob = await _member(client, "Alice"), await _member(client, "Bob")
    before = (await client.get(f"{API}/stats", headers=bearer(alice))).json()

    post = await _post(client, alice, "Two weeks")
    await _post(client, bob, "Finished my reading goal", type="goal_completed")
    await _post(client, bob, "Bob reached 3 days", type="milestone_share")
    await client.put(f"{API}/posts/{post['id']}/love", headers=bearer(bob))
    await client.post(
        f"{API}/posts/{post['id']}/comments", headers=bearer(bob), json={"content": "Great"}
    )
    for session in (alice, bob, bob):
        assert (await client.post(f"{API}/heartbeat", headers=bearer(session))).status_code == 204

    # Cached for a minute (#291): the same answer until it runs out
    cached = (await client.get(f"{API}/stats", headers=bearer(alice))).json()
    assert cached == before
    clear_stats_cache()
    after = (await client.get(f"{API}/stats", headers=bearer(alice))).json()
    assert after["total_members"] >= 2
    assert after["online_members"] - before["online_members"] == 2
    # A shared goal counts; the automatic day share doesn't, as before.
    assert after["milestones_this_week"] - before["milestones_this_week"] == 2
    assert after["loves_this_week"] - before["loves_this_week"] == 1
    assert after["comments_this_week"] - before["comments_this_week"] == 1

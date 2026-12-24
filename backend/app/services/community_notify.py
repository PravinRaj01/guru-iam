"""Tell a member when someone comments on or loves their post (#292).

- A comment: one bell row and one push each. The push shows the comment's
  start (or the discreet words); the bell row only says there is one.
- Loves: one bell row per post per day, counting up as loves arrive, and a
  push only for the first love that day, so a popular post sends one push.
- Never for your own comment or love, never from someone on either side of a
  block, never when Settings → Reminders → Community is off, and no push in
  quiet hours (the bell row still appears). No names, ever: the reader of an
  anonymous post's notification is its author, and nobody else learns
  anything.

Both run after the response, with their own session, so a slow push service
never holds up the comment or the love.
"""

import logging
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import and_, exists, func, literal_column, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import SessionLocal
from app.models.community import CommunityBlock, CommunityComment, CommunityInteraction
from app.models.notifications import Notification
from app.models.profile import Profile
from app.services import delivery, push, push_text
from app.services.scheduled_notifications import Preferences

logger = logging.getLogger(__name__)

COMMENT = "community_comment"
LOVE = "community_love"
PREVIEW_CHARS = 120


def wants(preferences: Any) -> bool:
    """Settings → Reminders → Community: on unless turned off."""
    prefs = preferences if isinstance(preferences, dict) else {}  # JSONB: could be anything
    return prefs.get("community_updates") is not False


def post_url(post_id: uuid.UUID, anonymous: bool) -> str:
    """Opens the post's comments; `anonymous` keeps commenters' names hidden
    there, as the feed does for an anonymous post."""
    return f"/community?post={post_id}" + ("&anonymous=1" if anonymous else "")


def preview(text: str) -> str:
    text = " ".join(text.split())
    if len(text) <= PREVIEW_CHARS:
        return text
    return text[:PREVIEW_CHARS].rsplit(" ", 1)[0].rstrip(",.;:") + "…"


async def _audience(
    db: AsyncSession, post_id: uuid.UUID, actor_id: uuid.UUID
) -> tuple[CommunityInteraction, Profile] | None:
    """The post and its author's profile, when the author should hear about
    something `actor_id` did to it."""
    row = (
        await db.execute(
            select(CommunityInteraction, Profile)
            .join(Profile, Profile.id == CommunityInteraction.user_id)
            .where(CommunityInteraction.id == post_id)
        )
    ).one_or_none()
    if row is None:
        return None
    post, author = row
    if post.user_id == actor_id or not wants(author.notification_preferences):
        return None
    blocked = await db.scalar(
        select(
            exists().where(
                or_(
                    and_(
                        CommunityBlock.blocker_id == post.user_id,
                        CommunityBlock.blocked_id == actor_id,
                    ),
                    and_(
                        CommunityBlock.blocker_id == actor_id,
                        CommunityBlock.blocked_id == post.user_id,
                    ),
                )
            )
        )
    )
    return None if blocked else (post, author)


async def _push(
    db: AsyncSession, author: Profile, title: str, body: str, url: str, data: dict[str, Any]
) -> None:
    prefs = Preferences.read(author.notification_preferences)
    if prefs.is_quiet(datetime.now(UTC).astimezone(prefs.zone).time()):
        return
    recipient = await delivery.recipient(db, author.id)
    if not recipient.reachable:
        return
    lang = push_text.language(author.preferred_language)
    message = push.notification(title, body, url, data, lang=lang)
    batch = await delivery.send([(recipient, message)])
    await delivery.record(db, batch)
    await db.commit()


async def comment_added(post_id: uuid.UUID, comment_id: uuid.UUID) -> None:
    try:
        async with SessionLocal() as db:
            await _comment_added(db, post_id, comment_id)
    except Exception:  # a notification must never break anything else
        logger.exception("A comment notification failed")


async def _comment_added(db: AsyncSession, post_id: uuid.UUID, comment_id: uuid.UUID) -> None:
    comment = await db.get(CommunityComment, comment_id)
    if comment is None:
        return
    found = await _audience(db, post_id, comment.user_id)
    if found is None:
        return
    post, author = found
    url = post_url(post.id, bool(post.anonymous))
    data = {"post_id": str(post.id), "comment_id": str(comment.id)}
    added = await db.scalar(
        insert(Notification)
        .values(
            user_id=author.id,
            type=COMMENT,
            data=data,
            url=url,
            dedupe_key=f"{COMMENT}:{comment.id}",
        )
        .on_conflict_do_nothing(constraint="notifications_user_dedupe_unique")
        .returning(Notification.id)
    )
    await db.commit()
    if added is None:
        return
    words = push_text.COMMUNITY[push_text.language(author.preferred_language)]
    await _push(
        db, author, words["comment"], preview(comment.content), url, {"type": COMMENT, **data}
    )


async def post_loved(post_id: uuid.UUID, lover_id: uuid.UUID) -> None:
    try:
        async with SessionLocal() as db:
            await _post_loved(db, post_id, lover_id)
    except Exception:
        logger.exception("A love notification failed")


async def _post_loved(db: AsyncSession, post_id: uuid.UUID, lover_id: uuid.UUID) -> None:
    found = await _audience(db, post_id, lover_id)
    if found is None:
        return
    post, author = found
    count = post.love_count
    if count < 1:  # unloved again before this ran
        return
    zone = Preferences.read(author.notification_preferences).zone
    day = datetime.now(UTC).astimezone(zone).date().isoformat()
    url = post_url(post.id, bool(post.anonymous))
    data = {"post_id": str(post.id), "count": count}
    row = insert(Notification).values(
        user_id=author.id, type=LOVE, data=data, url=url, dedupe_key=f"{LOVE}:{post.id}:{day}"
    )
    # Later loves that day update the same row, bring it back to the top and
    # mark it unread; only the first one pushes. xmax is 0 on a fresh insert.
    first = await db.scalar(
        row.on_conflict_do_update(
            constraint="notifications_user_dedupe_unique",
            set_={"data": row.excluded.data, "read_at": None, "created_at": func.now()},
        ).returning(literal_column("xmax = 0"))
    )
    await db.commit()
    if not first:
        return
    words = push_text.COMMUNITY[push_text.language(author.preferred_language)]
    title = words["love_one"] if count == 1 else words["love"].format(count=count)
    await _push(db, author, title, words["love_body"], url, {"type": LOVE, **data})

"""Community feed: posts, loves, comments, stats and the online heartbeat
(Part 4, #6).

As with RLS before, every signed-in user reads every post and comment, and
only the author can edit or delete theirs (another user's answers 404). Posts
and comments are moderated on the server before they're saved. Anonymous
posts never carry their author.

#289: members report posts and comments and block each other; a post or
comment that three members report is hidden until a moderator looks at it.
Each reader sees neither what they reported nor anything from a member on
either side of a block. Authors always see their own.
"""

import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response, status
from sqlalchemy import Select, and_, delete, exists, func, or_, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert

from app.api.deps import CurrentUser, DbSession, require_moderator
from app.models.community import (
    CommunityBlock,
    CommunityComment,
    CommunityInteraction,
    CommunityReaction,
    CommunityReport,
)
from app.models.profile import OnlineMember, Profile
from app.models.users import User
from app.schemas.community import (
    CELEBRATIONS,
    Author,
    BlockCreate,
    BlockRead,
    CommentAuthor,
    CommentCreate,
    CommentRead,
    CommunityStats,
    NewPostCount,
    PostCreate,
    PostRead,
    PostType,
    PostUpdate,
    ReportCreate,
    ReportedItem,
)
from app.services import community_notify, mailer
from app.services.ai.safety import detect_crisis
from app.services.moderation import moderate

router = APIRouter(prefix="/community", tags=["community"])

ONLINE_WINDOW = timedelta(minutes=5)

_POST_NOT_FOUND = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Post not found")
_COMMENT_NOT_FOUND = HTTPException(
    status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found"
)


def _require_confirmed(user: CurrentUser) -> None:
    """#145: posting and commenting wait until the email is confirmed, but
    only while the server can send the link, so nobody is locked out."""
    if mailer.configured() and user.email_confirmed_at is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Confirm your email address to post in the community.",
        )


CRISIS_CODE = "crisis"
CRISIS_MESSAGE = (
    "It sounds like things are really hard right now. You don't have to face this alone: "
    "the helplines are there day and night."
)


def _check_crisis(text: str, crisis_ok: bool) -> None:
    """#288: words about suicide or self-harm aren't refused, and aren't posted
    without a pause either: the writer sees the helplines first (409), and the
    app sends the text again with `crisis_ok` if they still want to post it."""
    if not crisis_ok and detect_crisis(text):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": CRISIS_CODE, "message": CRISIS_MESSAGE},
        )


async def _moderate(db: DbSession, user: CurrentUser, text: str) -> None:
    """Raises 422 with the reason when `text` can't be posted. Any moderation
    log row is committed with the post, or, on a refusal, here: this runs
    before the handler changes anything, so that commit saves only the log."""
    problem = await moderate(db, user_id=user.id, text=text)
    if problem:
        await db.commit()
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=problem)


def _visible(model: type[CommunityInteraction] | type[CommunityComment], user_id: uuid.UUID):
    """#289: a reader sees their own posts and comments, and anyone else's
    that isn't hidden, that they haven't reported, and whose author isn't on
    either side of a block with them."""
    blocked = exists().where(
        or_(
            and_(CommunityBlock.blocker_id == user_id, CommunityBlock.blocked_id == model.user_id),
            and_(CommunityBlock.blocker_id == model.user_id, CommunityBlock.blocked_id == user_id),
        )
    )
    target = (
        CommunityReport.interaction_id
        if model is CommunityInteraction
        else CommunityReport.comment_id
    )
    reported = exists().where(CommunityReport.reporter_id == user_id, target == model.id)
    return or_(model.user_id == user_id, and_(model.hidden_at.is_(None), ~blocked, ~reported))


def _feed_query(user_id: uuid.UUID) -> Select:
    """Posts with their author, counts and whether the reader loved each. The
    counts are stored on the post (#291), kept in step by triggers."""
    post = CommunityInteraction
    loved_by_me = exists().where(
        CommunityReaction.interaction_id == post.id, CommunityReaction.user_id == user_id
    )
    return (
        select(
            post,
            Profile.pseudonym,
            Profile.level,
            Profile.xp,
            loved_by_me.label("loved_by_me"),
        )
        .outerjoin(Profile, Profile.id == post.user_id)
        .where(_visible(post, user_id))
    )


def _to_post(row, user_id: uuid.UUID) -> PostRead:
    post: CommunityInteraction = row[0]
    author = None
    if not post.anonymous:
        author = Author(pseudonym=row.pseudonym, level=row.level, xp=row.xp)
    return PostRead(
        id=post.id,
        type=post.type,
        message=post.message,
        anonymous=post.anonymous,
        created_at=post.created_at,
        public_profiles=author,
        love_count=post.love_count,
        comment_count=post.comment_count,
        loved_by_me=row.loved_by_me,
        is_mine=post.user_id == user_id,
    )


async def _read_post(db: DbSession, user_id: uuid.UUID, post_id: uuid.UUID) -> PostRead:
    query = _feed_query(user_id).where(CommunityInteraction.id == post_id)
    row = (await db.execute(query)).one_or_none()
    if row is None:
        raise _POST_NOT_FOUND
    return _to_post(row, user_id)


async def _post_exists(db: DbSession, user_id: uuid.UUID, post_id: uuid.UUID) -> None:
    """A post the reader can't see (hidden, reported, blocked) answers 404."""
    post = CommunityInteraction
    if await db.scalar(select(post.id).where(post.id == post_id, _visible(post, user_id))):
        return
    raise _POST_NOT_FOUND


async def _own_post(db: DbSession, user: CurrentUser, post_id: uuid.UUID) -> CommunityInteraction:
    post = await db.scalar(
        select(CommunityInteraction).where(
            CommunityInteraction.id == post_id, CommunityInteraction.user_id == user.id
        )
    )
    if post is None:
        raise _POST_NOT_FOUND
    return post


@router.get("/posts", response_model=list[PostRead])
async def list_posts(
    current_user: CurrentUser,
    db: DbSession,
    type: Annotated[list[PostType] | None, Query()] = None,
    mine: bool = False,
    since: datetime | None = None,
    sort: Literal["recent", "loves", "comments"] = "recent",
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    after: uuid.UUID | None = None,
) -> list[PostRead]:
    """Newest first, or most loved / most commented first (newest breaks
    ties). `type` may repeat (?type=milestone&type=goal_completed); `mine`
    keeps only the reader's own posts; `since` is inclusive.

    `after` is the last post of the page before (#290): the next page starts
    after it in the same order, read off the indexes (keyset, not offset, so
    posts added meanwhile don't repeat a page). A post that has gone since
    answers 404, and the client stops there."""
    post = CommunityInteraction
    query = _feed_query(current_user.id)
    if type:
        query = query.where(post.type.in_(type))
    if mine:
        query = query.where(post.user_id == current_user.id)
    if since is not None:
        query = query.where(post.created_at >= since)
    count = {"loves": post.love_count, "comments": post.comment_count}.get(sort)
    if after is not None:
        last = await db.get(post, after)
        if last is None:
            raise _POST_NOT_FOUND
        # created_at is never null in practice (the column default); the
        # epoch stands in so an old null row can't break the comparison.
        at = func.coalesce(post.created_at, datetime(1970, 1, 1, tzinfo=UTC))
        last_at = last.created_at or datetime(1970, 1, 1, tzinfo=UTC)
        older = tuple_(at, post.id) < tuple_(last_at, last.id)
        if count is None:
            query = query.where(older)
        else:
            mark = getattr(last, f"{sort[:-1]}_count")
            query = query.where(or_(count < mark, and_(count == mark, older)))
    newest = (post.created_at.desc().nulls_last(), post.id.desc())
    query = query.order_by(*newest) if count is None else query.order_by(count.desc(), *newest)
    rows = (await db.execute(query.limit(limit))).all()
    return [_to_post(row, current_user.id) for row in rows]


@router.get("/posts/new", response_model=NewPostCount)
async def count_new_posts(
    current_user: CurrentUser,
    db: DbSession,
    since: datetime,
    type: Annotated[list[PostType] | None, Query()] = None,
) -> NewPostCount:
    """How many posts arrived after `since` (exclusive), for the "N new posts"
    button (#291): the open feed polls this instead of reloading every post."""
    post = CommunityInteraction
    query = (
        select(func.count())
        .select_from(post)
        .where(post.created_at > since, _visible(post, current_user.id))
    )
    if type:
        query = query.where(post.type.in_(type))
    return NewPostCount(count=await db.scalar(query) or 0)


@router.post("/posts", response_model=PostRead, status_code=status.HTTP_201_CREATED)
async def create_post(payload: PostCreate, current_user: CurrentUser, db: DbSession) -> PostRead:
    _require_confirmed(current_user)
    _check_crisis(payload.message, payload.crisis_ok)
    await _moderate(db, current_user, payload.message)
    post = CommunityInteraction(
        user_id=current_user.id,
        type=payload.type,
        message=payload.message.strip(),
        anonymous=payload.anonymous,
    )
    db.add(post)
    await db.commit()
    return await _read_post(db, current_user.id, post.id)


@router.patch("/posts/{post_id}", response_model=PostRead)
async def edit_post(
    post_id: uuid.UUID, payload: PostUpdate, current_user: CurrentUser, db: DbSession
) -> PostRead:
    post = await _own_post(db, current_user, post_id)
    _check_crisis(payload.message, payload.crisis_ok)
    await _moderate(db, current_user, payload.message)
    post.message = payload.message.strip()
    await db.commit()
    return await _read_post(db, current_user.id, post_id)


@router.delete("/posts/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_post(post_id: uuid.UUID, current_user: CurrentUser, db: DbSession) -> Response:
    """Its comments and loves go with it (ON DELETE CASCADE)."""
    post = await _own_post(db, current_user, post_id)
    await db.delete(post)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/posts/{post_id}/love", status_code=status.HTTP_204_NO_CONTENT)
async def love_post(
    post_id: uuid.UUID, current_user: CurrentUser, db: DbSession, background: BackgroundTasks
) -> Response:
    """Idempotent: loving a post twice keeps one love. A new love tells the
    author (#292), grouped per post per day."""
    await _post_exists(db, current_user.id, post_id)
    added = await db.scalar(
        insert(CommunityReaction)
        .values(interaction_id=post_id, user_id=current_user.id, reaction_type="love")
        .on_conflict_do_nothing(index_elements=["interaction_id", "user_id"])
        .returning(CommunityReaction.id)
    )
    await db.commit()
    if added is not None:
        background.add_task(community_notify.post_loved, post_id, current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/posts/{post_id}/love", status_code=status.HTTP_204_NO_CONTENT)
async def unlove_post(post_id: uuid.UUID, current_user: CurrentUser, db: DbSession) -> Response:
    await _post_exists(db, current_user.id, post_id)
    await db.execute(
        delete(CommunityReaction).where(
            CommunityReaction.interaction_id == post_id,
            CommunityReaction.user_id == current_user.id,
        )
    )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _to_comment(row, user_id: uuid.UUID) -> CommentRead:
    comment: CommunityComment = row[0]
    return CommentRead(
        id=comment.id,
        interaction_id=comment.interaction_id,
        content=comment.content,
        created_at=comment.created_at,
        # #297: replies under an anonymous post carry no name, so the response
        # can't reveal who wrote the post (or anyone else in the thread).
        public_profiles=None if row.anonymous else CommentAuthor(pseudonym=row.pseudonym),
        is_mine=comment.user_id == user_id,
    )


def _comments_query() -> Select:
    """Each comment with its writer's pseudonym and whether its post is anonymous."""
    return (
        select(CommunityComment, Profile.pseudonym, CommunityInteraction.anonymous)
        .join(CommunityInteraction, CommunityInteraction.id == CommunityComment.interaction_id)
        .outerjoin(Profile, Profile.id == CommunityComment.user_id)
    )


@router.get("/posts/{post_id}/comments", response_model=list[CommentRead])
async def list_comments(
    post_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> list[CommentRead]:
    """Oldest first."""
    await _post_exists(db, current_user.id, post_id)
    query = (
        _comments_query()
        .where(
            CommunityComment.interaction_id == post_id,
            _visible(CommunityComment, current_user.id),
        )
        .order_by(CommunityComment.created_at, CommunityComment.id)
    )
    return [_to_comment(row, current_user.id) for row in (await db.execute(query)).all()]


@router.post(
    "/posts/{post_id}/comments", response_model=CommentRead, status_code=status.HTTP_201_CREATED
)
async def add_comment(
    post_id: uuid.UUID,
    payload: CommentCreate,
    current_user: CurrentUser,
    db: DbSession,
    background: BackgroundTasks,
) -> CommentRead:
    """Tells the post's author (#292), after the response."""
    _require_confirmed(current_user)
    await _post_exists(db, current_user.id, post_id)
    _check_crisis(payload.content, payload.crisis_ok)
    await _moderate(db, current_user, payload.content)
    comment = CommunityComment(
        interaction_id=post_id, user_id=current_user.id, content=payload.content.strip()
    )
    db.add(comment)
    await db.commit()
    background.add_task(community_notify.comment_added, post_id, comment.id)
    row = (await db.execute(_comments_query().where(CommunityComment.id == comment.id))).one()
    return _to_comment(row, current_user.id)


@router.delete("/comments/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_comment(
    comment_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> Response:
    comment = await db.scalar(
        select(CommunityComment).where(
            CommunityComment.id == comment_id, CommunityComment.user_id == current_user.id
        )
    )
    if comment is None:
        raise _COMMENT_NOT_FOUND
    await db.delete(comment)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- reports and blocks (#289) -----------------------------------------------

# Open reports from this many members hide a post or comment until a
# moderator restores or removes it.
AUTO_HIDE_REPORTS = 3


async def _file_report(
    db: DbSession,
    user: CurrentUser,
    target: CommunityInteraction | CommunityComment,
    payload: ReportCreate,
) -> None:
    if target.user_id == user.id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="You can't report your own words.",
        )
    column = (
        CommunityReport.interaction_id
        if isinstance(target, CommunityInteraction)
        else CommunityReport.comment_id
    )
    details = (payload.details or "").strip() or None
    await db.execute(
        insert(CommunityReport)
        .values(
            {
                "reporter_id": user.id,
                column.key: target.id,
                "reason": payload.reason,
                "details": details,
            }
        )
        .on_conflict_do_nothing()
    )
    open_reports = await db.scalar(
        select(func.count())
        .select_from(CommunityReport)
        .where(column == target.id, CommunityReport.resolved_at.is_(None))
    )
    if target.hidden_at is None and open_reports >= AUTO_HIDE_REPORTS:
        target.hidden_at = func.now()
    await db.commit()


@router.post("/posts/{post_id}/report", status_code=status.HTTP_204_NO_CONTENT)
async def report_post(
    post_id: uuid.UUID, payload: ReportCreate, current_user: CurrentUser, db: DbSession
) -> Response:
    """The reader stops seeing the post at once; three members' reports hide
    it for everyone until a moderator looks."""
    post = CommunityInteraction
    target = await db.scalar(
        select(post).where(post.id == post_id, _visible(post, current_user.id))
    )
    if target is None:
        raise _POST_NOT_FOUND
    await _file_report(db, current_user, target, payload)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/comments/{comment_id}/report", status_code=status.HTTP_204_NO_CONTENT)
async def report_comment(
    comment_id: uuid.UUID, payload: ReportCreate, current_user: CurrentUser, db: DbSession
) -> Response:
    comment = CommunityComment
    target = await db.scalar(
        select(comment).where(comment.id == comment_id, _visible(comment, current_user.id))
    )
    if target is None:
        raise _COMMENT_NOT_FOUND
    await _file_report(db, current_user, target, payload)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/blocks", status_code=status.HTTP_204_NO_CONTENT)
async def block_member(payload: BlockCreate, current_user: CurrentUser, db: DbSession) -> Response:
    """Blocks whoever wrote the post or comment. The app sends what it shows,
    never a user id, so blocking an anonymous writer reveals nobody."""
    if payload.post_id is not None:
        post = CommunityInteraction
        row = (
            await db.execute(
                select(post.user_id, post.anonymous).where(
                    post.id == payload.post_id, _visible(post, current_user.id)
                )
            )
        ).one_or_none()
        if row is None:
            raise _POST_NOT_FOUND
        author, anonymous = row.user_id, bool(row.anonymous)
    else:
        # Comments under an anonymous post show no names either, so a block
        # made from one shows none.
        comment = CommunityComment
        row = (
            await db.execute(
                select(comment.user_id, CommunityInteraction.anonymous)
                .join(CommunityInteraction, CommunityInteraction.id == comment.interaction_id)
                .where(comment.id == payload.comment_id, _visible(comment, current_user.id))
            )
        ).one_or_none()
        if row is None:
            raise _COMMENT_NOT_FOUND
        author, anonymous = row.user_id, bool(row.anonymous)
    if author == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="You can't block yourself."
        )
    block = insert(CommunityBlock).values(
        blocker_id=current_user.id, blocked_id=author, anonymous=anonymous
    )
    # Once blocked from something signed with a name, the list shows the name.
    await db.execute(
        block.on_conflict_do_update(
            index_elements=["blocker_id", "blocked_id"],
            set_={"anonymous": and_(CommunityBlock.anonymous, block.excluded.anonymous)},
        )
    )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/blocks", response_model=list[BlockRead])
async def list_blocks(current_user: CurrentUser, db: DbSession) -> list[BlockRead]:
    """Newest first. A block made from an anonymous post shows no name."""
    query = (
        select(CommunityBlock, Profile.pseudonym)
        .outerjoin(Profile, Profile.id == CommunityBlock.blocked_id)
        .where(CommunityBlock.blocker_id == current_user.id)
        .order_by(CommunityBlock.created_at.desc(), CommunityBlock.id)
    )
    return [
        BlockRead(
            id=block.id,
            pseudonym=None if block.anonymous else pseudonym,
            created_at=block.created_at,
        )
        for block, pseudonym in (await db.execute(query)).all()
    ]


@router.delete("/blocks/{block_id}", status_code=status.HTTP_204_NO_CONTENT)
async def unblock_member(block_id: uuid.UUID, current_user: CurrentUser, db: DbSession) -> Response:
    result = await db.execute(
        delete(CommunityBlock).where(
            CommunityBlock.id == block_id, CommunityBlock.blocker_id == current_user.id
        )
    )
    if result.rowcount == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Block not found")
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- moderation (#289) --------------------------------------------------------

Moderator = Annotated[User, Depends(require_moderator)]
ModeratedKind = Literal["posts", "comments"]
_MODERATION_QUEUE_LIMIT = 500


@router.get("/moderation/reports", response_model=list[ReportedItem])
async def moderation_queue(moderator: Moderator, db: DbSession) -> list[ReportedItem]:
    """Posts and comments with open reports, most reported first."""
    reports = (
        await db.scalars(
            select(CommunityReport)
            .where(CommunityReport.resolved_at.is_(None))
            .order_by(CommunityReport.created_at)
            .limit(_MODERATION_QUEUE_LIMIT)
        )
    ).all()
    groups: dict[tuple[str, uuid.UUID], list[CommunityReport]] = {}
    for report in reports:
        if report.interaction_id is not None:
            key = ("post", report.interaction_id)
        else:
            key = ("comment", report.comment_id)
        groups.setdefault(key, []).append(report)

    targets: dict[tuple[str, uuid.UUID], tuple] = {}
    post_ids = [i for kind, i in groups if kind == "post"]
    comment_ids = [i for kind, i in groups if kind == "comment"]
    if post_ids:
        post = CommunityInteraction
        rows = await db.execute(
            select(post, Profile.pseudonym)
            .outerjoin(Profile, Profile.id == post.user_id)
            .where(post.id.in_(post_ids))
        )
        for item, pseudonym in rows.all():
            name = None if item.anonymous else pseudonym
            targets[("post", item.id)] = (item.message, name, bool(item.anonymous), item)
    if comment_ids:
        # Replies under an anonymous post show no names in the app; nor here.
        rows = await db.execute(_comments_query().where(CommunityComment.id.in_(comment_ids)))
        for item, pseudonym, under_anonymous in rows.all():
            hidden_name = bool(under_anonymous)
            name = None if hidden_name else pseudonym
            targets[("comment", item.id)] = (item.content, name, hidden_name, item)

    queue = []
    for key, items in groups.items():
        if key not in targets:
            continue
        words, author, anonymous, item = targets[key]
        reasons: dict[str, int] = {}
        for report in items:
            reasons[report.reason] = reasons.get(report.reason, 0) + 1
        queue.append(
            ReportedItem(
                kind=key[0],
                id=key[1],
                text=words,
                author=author,
                anonymous=anonymous,
                created_at=item.created_at,
                hidden_at=item.hidden_at,
                report_count=len(items),
                reasons=reasons,
                details=[r.details for r in items if r.details],
                first_reported_at=items[0].created_at,
            )
        )
    queue.sort(key=lambda entry: (-entry.report_count, entry.first_reported_at))
    return queue


async def _moderated(
    db: DbSession, kind: ModeratedKind, item_id: uuid.UUID
) -> CommunityInteraction | CommunityComment:
    model = CommunityInteraction if kind == "posts" else CommunityComment
    item = await db.get(model, item_id)
    if item is None:
        raise _POST_NOT_FOUND if kind == "posts" else _COMMENT_NOT_FOUND
    return item


@router.post("/moderation/{kind}/{item_id}/{action}", status_code=status.HTTP_204_NO_CONTENT)
async def moderate_item(
    kind: ModeratedKind,
    item_id: uuid.UUID,
    action: Literal["hide", "restore"],
    moderator: Moderator,
    db: DbSession,
) -> Response:
    """Hide keeps it from everyone but its author; restore shows it again.
    Either way its open reports are closed."""
    item = await _moderated(db, kind, item_id)
    if action == "hide":
        if item.hidden_at is None:
            item.hidden_at = func.now()
    else:
        item.hidden_at = None
    column = CommunityReport.interaction_id if kind == "posts" else CommunityReport.comment_id
    await db.execute(
        update(CommunityReport)
        .where(column == item_id, CommunityReport.resolved_at.is_(None))
        .values(resolved_at=func.now(), resolved_by=moderator.id)
    )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/moderation/{kind}/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_item(
    kind: ModeratedKind, item_id: uuid.UUID, moderator: Moderator, db: DbSession
) -> Response:
    """Removes it for good; its reports, comments and loves go with it."""
    item = await _moderated(db, kind, item_id)
    await db.delete(item)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/heartbeat", status_code=status.HTTP_204_NO_CONTENT)
async def heartbeat(current_user: CurrentUser, db: DbSession) -> Response:
    """Marks the reader as online for the next five minutes."""
    await db.execute(
        insert(OnlineMember)
        .values(user_id=current_user.id, last_seen=func.now())
        .on_conflict_do_update(index_elements=["user_id"], set_={"last_seen": func.now()})
    )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# Stats count five tables; every open Community screen asks for them, so one
# answer serves everyone on this instance for a minute (#291).
STATS_TTL_SECONDS = 60
_stats_cache: dict[str, tuple[float, CommunityStats]] = {}


def clear_stats_cache() -> None:
    _stats_cache.clear()


@router.get("/stats", response_model=CommunityStats)
async def community_stats(current_user: CurrentUser, db: DbSession) -> CommunityStats:
    cached = _stats_cache.get("stats")
    if cached and time.monotonic() - cached[0] < STATS_TTL_SECONDS:
        return cached[1]
    stats = await _count_stats(db)
    _stats_cache["stats"] = (time.monotonic(), stats)
    return stats


async def _count_stats(db: DbSession) -> CommunityStats:
    now = datetime.now(UTC)
    week_ago = now - timedelta(days=7)

    async def count(model, *where) -> int:
        return await db.scalar(select(func.count()).select_from(model).where(and_(True, *where)))

    return CommunityStats(
        total_members=await count(Profile),
        online_members=await count(OnlineMember, OnlineMember.last_seen > now - ONLINE_WINDOW),
        milestones_this_week=await count(
            CommunityInteraction,
            CommunityInteraction.type.in_(CELEBRATIONS),
            CommunityInteraction.created_at >= week_ago,
        ),
        loves_this_week=await count(CommunityReaction, CommunityReaction.created_at >= week_ago),
        comments_this_week=await count(CommunityComment, CommunityComment.created_at >= week_ago),
    )

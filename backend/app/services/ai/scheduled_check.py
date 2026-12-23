"""The scheduled proactive check (MIGRATION_PLAN.md §8, AI_PLAN.md §8): every
4 hours, for each user with push on, the same check the dashboard runs on
demand (proactive.py). When it finds enough risk, it opens a conversation
with the coach's message and pushes a link to it.

Replaces proactive-check-scheduled. As before: only users with a push
subscription and `proactive_enabled`, nothing during quiet hours, the
frequency cooldowns, no new check-in while one is unanswered, a conversation
titled "Recovery Coach Check-in" that opens on the coach's message, and the
same notification titles. Changes:
- Signals, scoring and cooldowns are the on-demand check's, so the dashboard
  and the schedule agree (see proactive.py for how those changed).
- A user's own model writes their message, never the shared providers. If
  their key can't be read they get the fixed message, not the shared models.
- Quiet hours count the minutes; the old job read only the hour, so quiet
  hours ending at 07:30 ended at 07:00.
- Model calls run a few at a time, most serious first, early in the run, so
  it ends within cron-job.org's 30 s; anyone left gets the fixed message.
- Before saving, the cooldown is checked again under the per-user lock, so a
  check-in the dashboard made meanwhile isn't doubled.
"""

import asyncio
import logging
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ai import UserAIModel
from app.models.chat import ChatMessage, Conversation
from app.models.notifications import Notification, PushSubscription
from app.models.profile import Profile
from app.services import llm_gateway, push, push_text, tracing
from app.services.ai import observability, own_model, proactive
from app.services.ai.own_model import OwnModelError
from app.services.llm_gateway import AIError, Completion, OwnModel
from app.services.scheduled_notifications import Preferences

logger = logging.getLogger(__name__)

FUNCTION = "proactive-check-scheduled"  # the name the admin AI pages know
TITLE = "Recovery Coach Check-in"
# cron-job.org gives up on a request after 30 s. Model calls start only in
# the first 15 s of a run (none with under 5 s left) and each takes at most
# 10 s, which leaves time to save and push.
AT_ONCE = 5
MODEL_SECONDS = 15.0
PUSH_AT_ONCE = 10
PREVIEW_CHARS = 100


@dataclass
class Candidate:
    profile: Profile
    subscription: PushSubscription  # one per user (unique user_id)
    assessment: proactive.Assessment
    model: OwnModel | None = None
    model_error: OwnModelError | None = None
    text: str = ""
    completion: Completion | None = None
    error: BaseException | None = None
    seconds: float = 0.0


@dataclass
class Report:
    checked: int = 0  # subscribed, proactive on, not in quiet hours
    needed: int = 0  # enough risk and past the cooldown
    created: int = 0
    without_model: int = 0  # got the fixed message
    sent: int = 0
    gone: int = 0
    failed: int = 0


def _title(assessment: proactive.Assessment, lang: str = "en") -> str:
    titles = push_text.COACH_TITLE[push_text.language(lang)]
    if assessment.critical:
        return titles["critical"]
    if assessment.score >= 0.6:
        return titles["high"]
    return titles["low"]


def preview(text: str) -> str:
    """The start of the message for the notification, cut at a word."""
    if len(text) <= PREVIEW_CHARS:
        return text
    return text[:PREVIEW_CHARS].rsplit(" ", 1)[0].rstrip(",.;:") + "…"


# --- 1. who needs a check-in -------------------------------------------------------


async def _candidates(db: AsyncSession, now: datetime, report: Report) -> list[Candidate]:
    rows = await db.execute(
        select(Profile, PushSubscription).join(
            PushSubscription, PushSubscription.user_id == Profile.id
        )
    )
    found: list[Candidate] = []
    for profile, subscription in rows.all():
        prefs = Preferences.read(profile.notification_preferences)
        if not proactive.enabled(profile) or prefs.is_quiet(now.astimezone(prefs.zone).time()):
            continue
        report.checked += 1
        if await proactive.pending(db, profile.id, now) is not None:
            continue  # the last one is still unanswered
        signals = await proactive.collect_signals(db, profile.id, profile, now)
        assessment = proactive.assess(signals)
        if not assessment.needed or await proactive.cooling_down(
            db, profile.id, profile, assessment, now
        ):
            continue
        candidate = Candidate(profile, subscription, assessment)
        row = await db.get(UserAIModel, profile.id)
        if row is not None:
            try:
                candidate.model = own_model.from_row(row)
            except OwnModelError as exc:
                candidate.model_error = exc
        found.append(candidate)
    # The most serious first, so they're inside the time budget.
    found.sort(
        key=lambda c: (c.assessment.critical, c.assessment.risk, c.assessment.score),
        reverse=True,
    )
    return found


# --- 2. the coach's words ----------------------------------------------------------


async def _write(candidates: list[Candidate], deadline: llm_gateway.Deadline) -> None:
    slots = asyncio.Semaphore(AT_ONCE)

    async def one(c: Candidate) -> None:
        async with slots:
            if c.model_error is not None:
                # Their own model can't be used, and the shared ones mustn't be.
                c.text, c.error = proactive.fallback_message(c.profile), c.model_error
                return
            # The gateway caps the shared models' calls at the time left, but
            # not a user's own model's, so none starts this late.
            if deadline.remaining() < llm_gateway.MIN_START_SECONDS:
                c.text = proactive.fallback_message(c.profile)
                c.error = AIError("no time left in this run for a model call")
                return
            # Each task has its own copy of the context: this sets the model
            # for this user's call only.
            llm_gateway.use_own_model(c.model)
            began = time.monotonic()
            try:
                async with tracing.trace(f"ai.{FUNCTION}", tags=["feature", "scheduled"]):
                    outcome = await proactive.message(c.profile, c.assessment, deadline)
                c.text, c.completion, c.error = outcome.value, outcome.completion, outcome.error
            except Exception as exc:  # one user's failure mustn't stop the run
                logger.exception("Scheduled check-in message failed")
                c.text, c.error = proactive.fallback_message(c.profile), exc
            c.seconds = time.monotonic() - began

    await asyncio.gather(*(one(c) for c in candidates))


# --- 3. save -----------------------------------------------------------------------


@dataclass
class Saved:
    candidate: Candidate
    message: dict[str, Any]


async def _save(db: AsyncSession, c: Candidate, now: datetime) -> Saved | None:
    """One user's conversation, message, check-in and log row, in one
    transaction under the per-user lock. None when the dashboard made a
    check-in while the model was writing this one: one made seconds ago is
    inside even the shortest cooldown."""
    user_id = c.profile.id
    if not await proactive.claim(db, user_id) or await proactive.cooling_down(
        db, user_id, c.profile, c.assessment, now
    ):
        await db.rollback()
        return None

    conversation = Conversation(user_id=user_id, title=TITLE)
    db.add(conversation)
    await db.flush()
    db.add(
        ChatMessage(
            user_id=user_id,
            conversation_id=conversation.id,
            role="assistant",
            content=c.text,
            metadata_={
                "is_proactive_intervention": True,
                "intervention_type": c.assessment.kind,
                "risk_score": c.assessment.score,
            },
        )
    )
    intervention = proactive.new_intervention(user_id, c.assessment, c.text)
    db.add(intervention)
    observability.record(
        db,
        user_id=user_id,
        function_name=FUNCTION,
        started=time.monotonic() - c.seconds,  # the model call's own time
        completion=c.completion,
        error=c.error,
        # Signal names only; the message can describe the user's situation.
        input_summary=", ".join(s.type for s in c.assessment.signals),
        response_summary=f"message, {len(c.text)} chars"
        if c.completion is not None
        else "fixed answer: no model answered",
        intervention_type=c.assessment.kind,
    )
    await db.flush()
    # The bell (#143) links to the conversation. No score and none of the
    # message: the list may be read over someone's shoulder.
    db.add(
        Notification(
            user_id=user_id,
            type="coach_check_in",
            data={"conversation_id": str(conversation.id), "critical": c.assessment.critical},
            url=f"/ai-agent?conversation={conversation.id}",
            dedupe_key=f"coach_check_in:{intervention.id}",
        )
    )
    message = push.notification(
        _title(c.assessment, c.profile.preferred_language),
        preview(c.text),
        f"/ai-agent?conversation={conversation.id}",
        {
            "type": "proactive_intervention",
            "intervention_id": str(intervention.id),
            "conversation_id": str(conversation.id),
            "risk_score": c.assessment.score,
            "is_critical": c.assessment.critical,
        },
        lang=push_text.language(c.profile.preferred_language),
    )
    await db.commit()
    return Saved(c, message)


# --- the run -----------------------------------------------------------------------


async def run(db: AsyncSession, now: datetime, *, dry_run: bool = False) -> Report:
    deadline = llm_gateway.Deadline(MODEL_SECONDS)  # counted from the start
    report = Report()
    candidates = await _candidates(db, now, report)
    report.needed = len(candidates)
    # No connection is held while the models are busy. The profiles and
    # subscriptions are detached first: a rollback in _save would expire them,
    # and reading an expired attribute would mean a lazy load.
    db.expunge_all()
    await db.commit()
    if dry_run or not candidates:
        return report

    await _write(candidates, deadline)

    saved: list[Saved] = []
    for c in candidates:
        try:
            if (s := await _save(db, c, now)) is not None:
                saved.append(s)
        except SQLAlchemyError:  # e.g. the account was deleted during the run
            logger.exception("Saving a scheduled check-in failed")
            await db.rollback()
    report.created = len(saved)
    report.without_model = sum(s.candidate.completion is None for s in saved)

    slots = asyncio.Semaphore(PUSH_AT_ONCE)

    async def send(s: Saved) -> push.PushResult:
        async with slots:
            try:
                return await push.send(
                    s.candidate.subscription,
                    s.message,
                    discreet=push.discreet(s.candidate.profile.notification_preferences),
                )
            except Exception:
                logger.exception("Scheduled check-in push failed")
                return push.PushResult(0, sent=False, gone=False)

    results = await asyncio.gather(*(send(s) for s in saved))
    gone = {s.candidate.subscription.id for s, r in zip(saved, results, strict=True) if r.gone}
    report.sent = sum(r.sent for r in results)
    report.gone = len(gone)
    # The check-in is saved either way: the dashboard shows it next time.
    report.failed = len(results) - report.sent - report.gone
    if gone:
        await db.execute(delete(PushSubscription).where(PushSubscription.id.in_(gone)))
        await db.commit()
    logger.info("Scheduled check-ins: %s", report)
    return report

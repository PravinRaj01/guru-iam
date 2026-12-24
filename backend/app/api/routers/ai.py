"""The small AI features under /ai (AI_PLAN.md §8). They replace nine Edge
Functions that ran with `verify_jwt = false`; every route here needs a
signed-in user and reads only that user's rows.

Each request that reaches a model writes one `ai_observability_logs` row under
the Edge Function's old name, and each feature allows 30 requests an hour per
user, counted from those rows (§9). Failures are logged and committed before
the error goes back.
"""

import time
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, NoReturn

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import func, select

from app.api.deps import CurrentUser, DbSession, use_own_model
from app.models.ai import AIIntervention, AIObservabilityLog
from app.models.chat import ChatMessage
from app.models.journal import JournalEntry
from app.models.profile import Profile
from app.schemas.ai import (
    AIActivity,
    BiometricsRequest,
    BiometricsResponse,
    CopingRequest,
    CopingResponse,
    GoalsRequest,
    GoalsResponse,
    InterventionRead,
    InterventionUpdate,
    MeditationRequest,
    MeditationResponse,
    MoodPatterns,
    MotivationResponse,
    ProactiveCheckResponse,
    SentimentRequest,
    SentimentResponse,
    TranscriptionResponse,
    TriggerRequest,
    TriggerResponse,
)
from app.services import llm_gateway, tracing
from app.services.ai import features, observability, proactive
from app.services.ai.features import Outcome
from app.services.llm_gateway import AIError, AINotConfigured, AllProvidersFailed

# Every route here runs on the user's own model when they have one (§6a).
router = APIRouter(prefix="/ai", tags=["ai"], dependencies=[Depends(use_own_model)])


NOT_CONFIGURED = "AI isn't set up on this server."
READINGS_NOT_SHARED = (
    "Your device health readings aren't shared with the AI. Allow it on the Wearables page "
    "or the app's Health screen, or use your own AI model in Settings."
)
MAX_AUDIO_BYTES = 4 * 1024 * 1024  # Vercel's request body limit is 4.5 MB
AUDIO_TYPES = {
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/mp4": "m4a",
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
}


def _error_message(exc: AIError) -> str:
    if isinstance(exc, AINotConfigured):
        return NOT_CONFIGURED
    if isinstance(exc, AllProvidersFailed):
        return exc.user_message
    return "AI is busy right now. Please try again in a minute."


async def _limit(db: DbSession, user: CurrentUser, function_name: str) -> None:
    await observability.enforce_limits(db, user.id, (function_name,), observability.FEATURE_LIMITS)


async def _fail(
    db: DbSession,
    user: CurrentUser,
    function_name: str,
    started: float,
    exc: AIError,
    input_summary: str | None,
) -> NoReturn:
    """Logs the failed request, commits, and answers 503."""
    observability.record(
        db,
        user_id=user.id,
        function_name=function_name,
        started=started,
        error=exc,
        input_summary=input_summary,
    )
    await db.commit()
    raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_error_message(exc))


async def _run[T](
    db: DbSession,
    user: CurrentUser,
    function_name: str,
    work: Callable[[], Awaitable[Outcome[T]]],
    *,
    input_summary: str | None,
    response_summary: Callable[[T], str | None] = lambda _: None,
    check_limit: bool = True,
) -> Outcome[T]:
    """Runs one feature inside a trace and logs it. A feature with a fixed
    answer returns it with `error` set; one without raises, and becomes a 503."""
    if check_limit:
        await _limit(db, user, function_name)
    started = time.monotonic()
    async with tracing.trace(f"ai.{function_name}", tags=["feature"]):
        try:
            outcome = await work()
        except AIError as exc:
            await _fail(db, user, function_name, started, exc, input_summary)
        except ValueError as exc:  # nothing left to analyse after sanitising
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
            ) from None
    observability.record(
        db,
        user_id=user.id,
        function_name=function_name,
        started=started,
        completion=outcome.completion,
        error=outcome.error,
        input_summary=input_summary,
        response_summary=response_summary(outcome.value)
        if outcome.from_ai
        else "fixed answer: no model answered",
    )
    return outcome


@router.post("/journal-sentiment", response_model=SentimentResponse)
async def journal_sentiment(
    payload: SentimentRequest, current_user: CurrentUser, db: DbSession
) -> dict[str, Any]:
    """Rates one of the user's journal entries and saves the result on it. The
    server reads the entry; the client no longer sends its text."""
    entry = await db.scalar(
        select(JournalEntry).where(
            JournalEntry.id == payload.entry_id, JournalEntry.user_id == current_user.id
        )
    )
    if entry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Entry not found")
    outcome = await _run(
        db,
        current_user,
        "analyze-journal-sentiment",
        lambda: features.journal_sentiment(entry.content),
        # Never the entry itself: only its size.
        input_summary=f"journal entry, {len(entry.content)} chars",
        response_summary=lambda s: f"{s.label} {s.score:.2f}",
    )
    entry.sentiment = outcome.value.model_dump()
    await db.commit()
    return {"sentiment": entry.sentiment}


@router.get("/mood-patterns", response_model=MoodPatterns, response_model_exclude_none=True)
async def mood_patterns(current_user: CurrentUser, db: DbSession) -> dict[str, Any]:
    """Plain statistics over the last 7 days of check-ins; no model."""
    return await features.mood_patterns(db, current_user.id)


@router.post("/triggers", response_model=TriggerResponse)
async def detect_triggers(
    payload: TriggerRequest, current_user: CurrentUser, db: DbSession
) -> dict[str, Any]:
    outcome = await _run(
        db,
        current_user,
        "detect-triggers",
        lambda: features.detect_triggers(payload.text),
        input_summary=f"journal draft, {len(payload.text)} chars",
        response_summary=lambda r: f"{r['trigger'] or 'none'} {r['confidence']:.2f}",
    )
    await db.commit()
    return outcome.value


@router.get("/motivation", response_model=MotivationResponse)
async def motivation(current_user: CurrentUser, db: DbSession) -> dict[str, Any]:
    """A short message for the dashboard. It never fails: when no model answers,
    or the user reached the hourly limit, a fixed message stands in."""
    try:
        await _limit(db, current_user, "generate-motivation")
    except HTTPException:
        profile = await db.get(Profile, current_user.id)
        message = features.motivation_fallback(features.days_sober(profile))
        return {"message": message, "from_ai": False}
    outcome = await _run(
        db,
        current_user,
        "generate-motivation",
        lambda: features.motivation(db, current_user.id),
        input_summary=None,
        response_summary=lambda m: m,
        check_limit=False,
    )
    await db.commit()
    return {"message": outcome.value, "from_ai": outcome.from_ai}


@router.post("/meditation", response_model=MeditationResponse)
async def meditation(
    payload: MeditationRequest, current_user: CurrentUser, db: DbSession
) -> dict[str, Any]:
    outcome = await _run(
        db,
        current_user,
        "generate-meditation",
        lambda: features.meditation(payload.title, payload.description, payload.duration),
        input_summary=observability.clip(payload.title),
        response_summary=lambda s: f"script, {len(s)} chars",
    )
    await db.commit()
    return {"script": outcome.value}


@router.post("/coping-strategies", response_model=CopingResponse)
async def coping_strategies(
    payload: CopingRequest, current_user: CurrentUser, db: DbSession
) -> dict[str, Any]:
    outcome = await _run(
        db,
        current_user,
        "suggest-coping-strategies",
        lambda: features.coping_strategies(payload.situation),
        input_summary=observability.clip(payload.situation),
        response_summary=lambda s: "; ".join(x["title"] for x in s),
    )
    await db.commit()
    return {"strategies": outcome.value, "from_ai": outcome.from_ai}


@router.post("/recovery-goals", response_model=GoalsResponse)
async def recovery_goals(
    payload: GoalsRequest, current_user: CurrentUser, db: DbSession
) -> dict[str, Any]:
    outcome = await _run(
        db,
        current_user,
        "suggest-recovery-goals",
        lambda: features.recovery_goals(db, current_user.id, payload.user_prompt),
        input_summary=observability.clip(payload.user_prompt),
        response_summary=lambda s: "; ".join(x["title"] for x in s),
    )
    await db.commit()
    return {"suggestions": outcome.value, "from_ai": outcome.from_ai}


@router.post("/biometrics-analysis", response_model=BiometricsResponse)
async def biometrics_analysis(
    payload: BiometricsRequest, current_user: CurrentUser, db: DbSession
) -> dict[str, Any]:
    """Analyses one of the user's readings (the latest when `log_id` is left
    out) against this week's. Readings are saved with POST /biometric-logs."""

    async def work() -> Outcome[dict[str, Any]]:
        try:
            outcome = await features.biometrics_analysis(db, current_user.id, payload.log_id)
        except features.ReadingsNotShared:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail=READINGS_NOT_SHARED
            ) from None
        if outcome is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reading not found")
        return outcome

    outcome = await _run(
        db,
        current_user,
        "analyze-biometrics",
        work,
        input_summary=f"reading {payload.log_id or 'latest'}",
        response_summary=lambda a: f"risk {a['risk_level']}, {len(a['insights'])} insights",
    )
    await db.commit()
    value = dict(outcome.value)
    historical_count = value.pop("historical_count")
    return {"analysis": value, "historical_count": historical_count, "from_ai": outcome.from_ai}


@router.post("/transcribe", response_model=TranscriptionResponse)
async def transcribe(
    file: Annotated[UploadFile, File(description="The recording, at most 4 MB")],
    current_user: CurrentUser,
    db: DbSession,
) -> dict[str, Any]:
    """Speech to text for voice input. The audio goes to Groq Whisper as it is:
    it can't be scrubbed first (AI_PLAN.md §9a)."""
    content_type = (file.content_type or "").split(";")[0].strip().lower()
    extension = AUDIO_TYPES.get(content_type)
    if extension is None:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Send a webm, ogg, mp4, mp3 or wav recording.",
        )
    audio = await file.read(MAX_AUDIO_BYTES + 1)
    if len(audio) > MAX_AUDIO_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="The recording is too long. Keep it under about 4 minutes.",
        )
    if not audio:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="The recording is empty."
        )

    function_name = "transcribe-audio"
    await _limit(db, current_user, function_name)
    summary = f"{len(audio) // 1024} KB {content_type}"
    started = time.monotonic()
    async with tracing.trace(f"ai.{function_name}", tags=["feature"]):
        try:
            result = await llm_gateway.transcribe(audio, f"audio.{extension}", content_type)
        except AIError as exc:
            await _fail(db, current_user, function_name, started, exc, summary)
    log = observability.record(
        db,
        user_id=current_user.id,
        function_name=function_name,
        started=started,
        input_summary=summary,
        response_summary=f"{len(result.text)} chars",
    )
    log.model_used = result.label
    await db.commit()
    return {"text": result.text}


@router.post(
    "/proactive-check", response_model=ProactiveCheckResponse, response_model_exclude_none=True
)
async def proactive_check(current_user: CurrentUser, db: DbSession) -> dict[str, Any]:
    """The dashboard asks every few minutes whether the coach should check in.
    It answers with the latest check-in the user hasn't answered, or makes a
    new one when their data shows enough risk and the cooldown has passed
    (app/services/ai/proactive.py). POST, because it can save a row and call a
    model. The cooldown also bounds model calls to one an hour per user."""
    profile = await db.get(Profile, current_user.id)
    if not proactive.enabled(profile):
        return {"needs_intervention": False, "risk_score": 0.0, "signals_detected": 0}
    existing = await proactive.pending(db, current_user.id)
    if existing is not None:
        return {"needs_intervention": True, "intervention": existing, "is_existing": True}

    signals = await proactive.collect_signals(db, current_user.id, profile)
    assessment = proactive.assess(signals)
    quiet = {
        "needs_intervention": False,
        "risk_score": assessment.score,
        "signals_detected": len(signals),
    }
    if not assessment.needed:
        return quiet
    if not await proactive.claim(db, current_user.id) or await proactive.cooling_down(
        db, current_user.id, profile, assessment
    ):
        return quiet

    started = time.monotonic()
    async with tracing.trace("ai.proactive-check", tags=["feature"]):
        outcome = await proactive.message(profile, assessment)
    intervention = proactive.new_intervention(current_user.id, assessment, outcome.value)
    db.add(intervention)
    observability.record(
        db,
        user_id=current_user.id,
        function_name="proactive-check",
        started=started,
        completion=outcome.completion,
        error=outcome.error,
        # Signal names only; the message can describe the user's situation.
        input_summary=", ".join(s.type for s in signals),
        response_summary=f"message, {len(outcome.value)} chars"
        if outcome.from_ai
        else "fixed answer: no model answered",
        intervention_type=assessment.kind,
    )
    await db.commit()
    await db.refresh(intervention)
    return {
        "needs_intervention": True,
        "intervention": intervention,
        "risk_signals": [vars(s) for s in signals],
        "risk_score": assessment.score,
    }


@router.patch("/interventions/{intervention_id}", response_model=InterventionRead)
async def answer_intervention(
    intervention_id: uuid.UUID,
    payload: InterventionUpdate,
    current_user: CurrentUser,
    db: DbSession,
) -> AIIntervention:
    """Marks one of the user's check-ins answered, with what they did and
    whether it helped. Another user's check-in is a 404."""
    intervention = await db.scalar(
        select(AIIntervention).where(
            AIIntervention.id == intervention_id, AIIntervention.user_id == current_user.id
        )
    )
    if intervention is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Check-in not found")
    if not intervention.was_acknowledged:
        intervention.was_acknowledged = True
        intervention.acknowledged_at = datetime.now(UTC)
    for field in payload.model_fields_set:
        setattr(intervention, field, getattr(payload, field))
    await db.commit()
    await db.refresh(intervention)
    return intervention


@router.get("/activity", response_model=AIActivity)
async def my_activity(current_user: CurrentUser, db: DbSession) -> AIActivity:
    """The AI Observability page: the user's own recent AI calls, the coach's
    check-ins and this week's counts. Every query is the caller's rows only."""
    log = AIObservabilityLog
    mine = log.user_id == current_user.id
    now = datetime.now(UTC)
    week_ago, two_weeks_ago = now - timedelta(days=7), now - timedelta(days=14)
    calls = await db.scalars(select(log).where(mine).order_by(log.created_at.desc()).limit(50))
    check_ins = await db.scalars(
        select(AIIntervention)
        .where(AIIntervention.user_id == current_user.id)
        .order_by(AIIntervention.created_at.desc())
        .limit(10)
    )
    this_week, last_week = (
        await db.execute(
            select(
                func.count().filter(log.created_at >= week_ago),
                func.count().filter(log.created_at >= two_weeks_ago, log.created_at < week_ago),
            ).where(mine)
        )
    ).one()
    messages = await db.scalar(
        select(func.count())
        .select_from(ChatMessage)
        .where(ChatMessage.user_id == current_user.id, ChatMessage.created_at >= week_ago)
    )
    return AIActivity(
        calls=list(calls),
        check_ins=list(check_ins),
        calls_this_week=this_week,
        calls_last_week=last_week,
        chat_messages_this_week=messages or 0,
    )

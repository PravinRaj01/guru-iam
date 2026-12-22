"""The small AI features (AI_PLAN.md §8): one function each. They read what
they need from the database, scoped to the user, and run on the content chain.

Each returns an `Outcome`: the value the route sends back, the completion when
a model answered, and the error when a feature fell back to its fixed answer,
as the Edge Functions did for motivation, coping strategies, goal suggestions
and the biometrics analysis. Features without a fixed answer raise AIError.
The routes write the log row.
"""

import random
import uuid
from collections import Counter
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from statistics import mean
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select, true
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.goals import Goal
from app.models.profile import Profile
from app.models.recovery import CheckIn
from app.models.wearables import BiometricLog
from app.services import health_sharing, llm_gateway
from app.services.ai import prompts
from app.services.ai.safety import sanitize_input
from app.services.llm_gateway import AIError, Completion


@dataclass
class Outcome[T]:
    value: T
    completion: Completion | None = None
    error: AIError | None = None  # set when the fixed answer stood in for a model

    @property
    def from_ai(self) -> bool:
        return self.completion is not None


def _lower(value: Any) -> Any:
    """Cleanable slip: "Positive " is "positive"."""
    return value.strip().lower() if isinstance(value, str) else value


def _content() -> list[llm_gateway.ChainEntry]:
    return llm_gateway.chain("content")


def _journal() -> list[llm_gateway.ChainEntry]:
    """For journal text: Groq first (AI_CHAIN_JOURNAL in config.py)."""
    return llm_gateway.chain("journal")


def _messages(system: str, user: str) -> list[dict[str, str]]:
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


async def _profile(db: AsyncSession, user_id: uuid.UUID) -> Profile | None:
    return await db.get(Profile, user_id)


def days_sober(profile: Profile | None) -> int:
    if profile is None or profile.sobriety_start_date is None:
        return 0
    return max((datetime.now(UTC) - profile.sobriety_start_date).days, 0)


# --- journal sentiment ------------------------------------------------------


class Sentiment(BaseModel):
    label: Literal["positive", "negative", "neutral"]
    score: float = Field(ge=0, le=1)

    @field_validator("label", mode="before")
    @classmethod
    def _clean_label(cls, value: Any) -> Any:
        return _lower(value)


async def journal_sentiment(text: str) -> Outcome[Sentiment]:
    entry = sanitize_input(text, 10_000)
    if not entry:
        raise ValueError("The entry has no text to analyse.")
    completion = await llm_gateway.complete(
        _messages(prompts.SENTIMENT, entry),
        _journal(),
        schema=Sentiment,
        max_tokens=300,
        temperature=0.1,
    )
    return Outcome(completion.parsed, completion)


# --- mood patterns (statistics, no model) ---------------------------------------


async def mood_patterns(db: AsyncSession, user_id: uuid.UUID) -> dict[str, Any]:
    """The last 7 days of check-ins, summarised as the Edge Function did."""
    since = datetime.now(UTC) - timedelta(days=7)
    rows = (
        await db.execute(
            select(CheckIn.mood, CheckIn.urge_intensity)
            .where(CheckIn.user_id == user_id, CheckIn.created_at >= since)
            .order_by(CheckIn.created_at.desc())
        )
    ).all()
    if not rows:
        return {
            "pattern": "Not enough data yet",
            "insight": "Keep logging your check-ins to see patterns!",
            "trend": "neutral",
        }
    avg_urge = sum(r.urge_intensity or 0 for r in rows) / len(rows)
    if avg_urge > 7:
        trend = "challenging"
        insight = "You've been experiencing strong urges. Remember to use your coping tools!"
    elif avg_urge < 4:
        trend = "positive"
        insight = "Great work! Your urges have been manageable this week."
    else:
        trend = "stable"
        insight = "Your mood has been consistent this week."
    most_common = Counter(r.mood for r in rows).most_common(1)[0][0]
    return {
        "pattern": f"Most common mood: {most_common}",
        "insight": insight,
        "trend": trend,
        "avgUrge": f"{avg_urge:.1f}",
        "totalCheckIns": len(rows),
    }


# --- trigger detection ------------------------------------------------------------

TriggerLabel = Literal[
    "stress and anxiety",
    "anger and frustration",
    "sadness and depression",
    "temptation and cravings",
    "loneliness and isolation",
    "boredom and restlessness",
    "peer pressure",
    "relationship conflict",
]


class TriggerReply(BaseModel):
    trigger: TriggerLabel
    confidence: float = Field(ge=0, le=1)
    topLabels: list[str] = Field(default_factory=list)  # noqa: N815 (the app's field name)
    topScores: list[float] = Field(default_factory=list)  # noqa: N815

    @field_validator("trigger", mode="before")
    @classmethod
    def _clean_trigger(cls, value: Any) -> Any:
        return _lower(value)


MIN_TRIGGER_CONFIDENCE = 0.4


async def detect_triggers(text: str) -> Outcome[dict[str, Any]]:
    entry = sanitize_input(text, 2000)
    if not entry:
        raise ValueError("There's no text to analyse.")
    completion = await llm_gateway.complete(
        _messages(prompts.TRIGGERS, entry),
        _journal(),
        schema=TriggerReply,
        max_tokens=400,
        temperature=0.2,
        time_limit=10,
        deadline=llm_gateway.Deadline(15),  # it runs while the user types
    )
    reply: TriggerReply = completion.parsed
    trigger = reply.trigger if reply.confidence > MIN_TRIGGER_CONFIDENCE else None
    # Cleanable slip: labels outside the list are dropped with their scores.
    pairs = [
        (label, score)
        for label, score in zip(
            (_lower(label) for label in reply.topLabels), reply.topScores, strict=False
        )
        if label in prompts.TRIGGER_LABELS
    ][:3]
    return Outcome(
        {
            "trigger": trigger,
            "confidence": reply.confidence,
            "copingStrategies": prompts.TRIGGER_STRATEGIES.get(trigger, []) if trigger else [],
            "allLabels": [label for label, _ in pairs],
            "allScores": [score for _, score in pairs],
        },
        completion,
    )


# --- motivation -----------------------------------------------------------------


def _usable_motivation(text: str) -> str | None:
    """The Edge Function's clean-up: drop wrapping quotes, keep a message of a
    sensible length (or its first sentence), end it with punctuation."""
    message = text.strip().strip("\"'“”").strip()
    if not 20 < len(message) < 200:
        first = message.split(".")[0].split("!")[0].split("?")[0].strip()
        if len(first) <= 20 or len(first) >= 200:
            return None
        message = first
    return message if message[-1] in ".!?" else message + "."


def motivation_fallback(days: int) -> str:
    return random.choice(
        [*prompts.MOTIVATION_FALLBACKS, f"{days} days of courage and determination. Keep going!"]
    )


async def motivation(db: AsyncSession, user_id: uuid.UUID) -> Outcome[str]:
    profile = await _profile(db, user_id)
    days = days_sober(profile)
    try:
        completion = await llm_gateway.complete(
            _messages(
                prompts.MOTIVATION,
                prompts.motivation_request(profile.addiction_type if profile else None, days),
            ),
            _content(),
            max_tokens=300,
            temperature=0.9,
            time_limit=10,
            deadline=llm_gateway.Deadline(15),
        )
    except AIError as exc:
        return Outcome(motivation_fallback(days), error=exc)
    message = _usable_motivation(completion.text)
    if message is None:
        return Outcome(motivation_fallback(days), error=AIError("reply was not a usable message"))
    return Outcome(message, completion)


# --- guided meditation ----------------------------------------------------------


async def meditation(title: str, description: str, duration_seconds: int) -> Outcome[str]:
    title = sanitize_input(title, 200)
    description = sanitize_input(description, 1000)
    if not title or not description:
        raise ValueError("The meditation needs a title and a description.")
    minutes = max(duration_seconds // 60, 1)
    completion = await llm_gateway.complete(
        _messages(prompts.MEDITATION, prompts.meditation_request(title, description, minutes)),
        _content(),
        max_tokens=2500,
        temperature=0.7,
        time_limit=30,
    )
    return Outcome(completion.text, completion)


# --- coping strategies ------------------------------------------------------------


class Strategy(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=600)
    actionSteps: list[str] = Field(min_length=1, max_length=6)  # noqa: N815


class StrategiesReply(BaseModel):
    strategies: list[Strategy] = Field(min_length=1, max_length=5)


async def coping_strategies(situation: str) -> Outcome[list[dict[str, Any]]]:
    text = sanitize_input(situation, 1000)
    if not text:
        raise ValueError("Describe the situation first.")
    try:
        completion = await llm_gateway.complete(
            _messages(prompts.COPING, text),
            _content(),
            schema=StrategiesReply,
            max_tokens=1200,
            temperature=0.7,
        )
    except AIError as exc:
        return Outcome(prompts.COPING_FALLBACK, error=exc)
    reply: StrategiesReply = completion.parsed
    return Outcome([s.model_dump() for s in reply.strategies], completion)


# --- recovery goal suggestions ----------------------------------------------------


class GoalSuggestion(BaseModel):
    title: str = Field(min_length=1, max_length=60)
    description: str = Field(min_length=1, max_length=400)
    target_days: Literal[7, 14, 30]


class GoalsReply(BaseModel):
    suggestions: list[GoalSuggestion] = Field(min_length=1, max_length=5)


async def recovery_goals(
    db: AsyncSession, user_id: uuid.UUID, focus: str
) -> Outcome[list[dict[str, Any]]]:
    profile = await _profile(db, user_id)
    goals = (
        await db.execute(select(Goal.title, Goal.completed).where(Goal.user_id == user_id))
    ).all()
    check_ins = (
        await db.execute(
            select(CheckIn.mood, CheckIn.urge_intensity)
            .where(CheckIn.user_id == user_id)
            .order_by(CheckIn.created_at.desc())
            .limit(5)
        )
    ).all()
    request = prompts.recovery_goals_request(
        days_sober=days_sober(profile),
        addiction_type=profile.addiction_type if profile else None,
        completed=[sanitize_input(g.title, 100) for g in goals if g.completed][:20],
        active=[sanitize_input(g.title, 100) for g in goals if not g.completed][:20],
        recent_check_ins=[f"mood {c.mood}, urge {c.urge_intensity}/10" for c in check_ins],
        focus=sanitize_input(focus, 500),
    )
    try:
        completion = await llm_gateway.complete(
            _messages(prompts.RECOVERY_GOALS, request),
            _content(),
            schema=GoalsReply,
            max_tokens=900,
            temperature=0.9,
        )
    except AIError as exc:
        return Outcome(prompts.RECOVERY_GOALS_FALLBACK, error=exc)
    reply: GoalsReply = completion.parsed
    return Outcome([s.model_dump() for s in reply.suggestions], completion)


# --- biometrics analysis ------------------------------------------------------------


class Insight(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=600)
    severity: Literal["info", "low", "medium", "high"]

    @field_validator("severity", mode="before")
    @classmethod
    def _clean_severity(cls, value: Any) -> Any:
        return _lower(value)


class Correlation(BaseModel):
    factor1: str
    factor2: str
    relationship: str


BIOMETRICS_MAX_ITEMS = 5


class BiometricsReply(BaseModel):
    insights: list[Insight] = Field(min_length=1, max_length=6)
    recommendations: list[str] = Field(default_factory=list, max_length=8)
    correlations: list[Correlation] = Field(default_factory=list, max_length=6)
    risk_level: Literal["low", "medium", "high"]

    @field_validator("risk_level", mode="before")
    @classmethod
    def _clean_risk(cls, value: Any) -> Any:
        return _lower(value)


_METRICS = (
    ("heart_rate", "Heart rate", "bpm"),
    ("sleep_hours", "Sleep", "hours"),
    ("steps", "Steps", ""),
    ("stress_level", "Stress", "/10"),
    ("hrv", "HRV", "ms"),
    ("blood_oxygen", "Blood oxygen", "%"),
)


def _number(value: Any) -> float | None:
    if value is None:
        return None
    return float(value) if isinstance(value, Decimal) else value


def _fmt(value: float | None, unit: str) -> str:
    if value is None:
        return "not recorded"
    shown = f"{value:.1f}".removesuffix(".0") if isinstance(value, float) else str(value)
    return f"{shown}{unit if unit.startswith('/') else (' ' + unit if unit else '')}"


def biometrics_request(
    reading: BiometricLog,
    week: list[BiometricLog],
    check_ins: list[Any],
    profile: Profile | None,
) -> str:
    """What the model sees: the reading, this week's averages and the check-in
    summary. No ids, names, notes or timestamps (AI_PLAN.md §9a)."""
    lines = [
        f"{days_sober(profile)} days in recovery from "
        f"{(profile.addiction_type if profile else None) or 'addiction'}.",
        "",
        "This reading:",
    ]
    for field, label, unit in _METRICS:
        lines.append(f"- {label}: {_fmt(_number(getattr(reading, field)), unit)}")
    lines += ["", f"Averages over {len(week)} readings in the last 7 days:"]
    for field, label, unit in _METRICS:
        values = [v for r in week if (v := _number(getattr(r, field))) is not None]
        lines.append(f"- {label}: {_fmt(mean(values) if values else None, unit)}")
    lines += ["", f"Check-ins in the last 7 days: {len(check_ins)}"]
    if check_ins:
        urges = [c.urge_intensity for c in check_ins if c.urge_intensity is not None]
        if urges:
            lines.append(f"- Average urge: {mean(urges):.1f}/10")
        lines.append(
            f"- Most common mood: {Counter(c.mood for c in check_ins).most_common(1)[0][0]}"
        )
    return "\n".join(lines)


class ReadingsNotShared(Exception):
    """The reading came from Google Health, and the user hasn't agreed that the
    shared models may receive those (#106)."""


async def biometrics_analysis(
    db: AsyncSession, user_id: uuid.UUID, log_id: uuid.UUID | None
) -> Outcome[dict[str, Any]] | None:
    """None when the user has no such reading (or none at all). Google Health
    readings count only when the AI may use them (app/services/health_sharing.py);
    ReadingsNotShared when those are all the user has asked about."""
    allowed = await health_sharing.ai_may_use_google(db, user_id)
    shared = (
        true() if allowed else BiometricLog.source.is_distinct_from(health_sharing.GOOGLE_SOURCE)
    )
    query = select(BiometricLog).where(BiometricLog.user_id == user_id)
    if log_id is not None:
        query = query.where(BiometricLog.id == log_id)
    else:
        query = query.order_by(BiometricLog.logged_at.desc().nulls_last()).limit(1)
    reading = await db.scalar(query.where(shared))
    if reading is None:
        if not allowed and await db.scalar(query) is not None:
            raise ReadingsNotShared
        return None
    since = datetime.now(UTC) - timedelta(days=7)
    week = list(
        await db.scalars(
            select(BiometricLog).where(
                BiometricLog.user_id == user_id, BiometricLog.logged_at >= since, shared
            )
        )
    )
    check_ins = (
        await db.execute(
            select(CheckIn.mood, CheckIn.urge_intensity).where(
                CheckIn.user_id == user_id, CheckIn.created_at >= since
            )
        )
    ).all()
    profile = await _profile(db, user_id)
    try:
        completion = await llm_gateway.complete(
            _messages(prompts.BIOMETRICS, biometrics_request(reading, week, check_ins, profile)),
            _content(),
            schema=BiometricsReply,
            max_tokens=1500,
            temperature=0.3,
        )
    except AIError as exc:
        value = {**prompts.BIOMETRICS_FALLBACK, "historical_count": len(week)}
        return Outcome(value, error=exc)
    reply: BiometricsReply = completion.parsed
    value = reply.model_dump()
    # Cleanable slip: at most 5 of each, so the card stays readable.
    for key in ("insights", "recommendations", "correlations"):
        value[key] = value[key][:BIOMETRICS_MAX_ITEMS]
    return Outcome({**value, "historical_count": len(week)}, completion)

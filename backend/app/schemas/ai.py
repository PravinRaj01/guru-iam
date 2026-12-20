"""Bodies for /ai/*. Response fields keep the names the Edge Functions
returned, so the components read them unchanged."""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.chat import ChatMessageRead


class _Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SentimentRequest(_Request):
    entry_id: uuid.UUID


class SentimentRead(BaseModel):
    label: Literal["positive", "negative", "neutral"]
    score: float


class SentimentResponse(BaseModel):
    sentiment: SentimentRead


class MoodPatterns(BaseModel):
    pattern: str
    insight: str
    trend: Literal["positive", "stable", "challenging", "neutral"]
    avgUrge: str | None = None  # noqa: N815 (the app's field names)
    totalCheckIns: int | None = None  # noqa: N815


class TriggerRequest(_Request):
    # Journal text; only the first 2,000 characters are analysed.
    text: str = Field(min_length=1, max_length=50_000)


class TriggerResponse(BaseModel):
    trigger: str | None
    confidence: float
    copingStrategies: list[str]  # noqa: N815
    allLabels: list[str]  # noqa: N815
    allScores: list[float]  # noqa: N815


class MotivationResponse(BaseModel):
    message: str
    # False when every model failed (or the hourly limit was reached) and a
    # fixed message stood in.
    from_ai: bool


class MeditationRequest(_Request):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1, max_length=1000)
    duration: int = Field(ge=60, le=3600, description="seconds")


class MeditationResponse(BaseModel):
    script: str


class CopingRequest(_Request):
    # Only the first 1,000 characters are used, as before.
    situation: str = Field(min_length=1, max_length=10_000)


class Strategy(BaseModel):
    title: str
    description: str
    actionSteps: list[str]  # noqa: N815


class CopingResponse(BaseModel):
    strategies: list[Strategy]
    from_ai: bool


class GoalsRequest(_Request):
    user_prompt: str = Field(default="", max_length=2000)


class GoalSuggestion(BaseModel):
    title: str
    description: str
    target_days: int


class GoalsResponse(BaseModel):
    suggestions: list[GoalSuggestion]
    from_ai: bool


class BiometricsRequest(_Request):
    # The reading to analyse; the latest one when left out.
    log_id: uuid.UUID | None = None


class BiometricsAnalysis(BaseModel):
    insights: list[dict[str, Any]]
    recommendations: list[str]
    correlations: list[dict[str, Any]]
    risk_level: Literal["low", "medium", "high"]


class BiometricsResponse(BaseModel):
    analysis: BiometricsAnalysis
    historical_count: int
    from_ai: bool


class TranscriptionResponse(BaseModel):
    text: str


# --- the coach (AI_PLAN.md §6.1) --------------------------------------------


class ChatRequest(_Request):
    conversation_id: uuid.UUID
    message: str = Field(min_length=1, max_length=2000)


class AgentMetrics(BaseModel):
    """The keys the Edge Function returned, which the chat badge reads."""

    autonomy_score: int
    tool_iterations: int
    read_tools: int
    write_tools: int
    crisis_detected: bool
    router_category: str
    model_used: str
    router_latency_ms: int
    language: str


class ChatResponse(BaseModel):
    response: str
    tools_used: list[str]
    response_time_ms: int
    agent_metrics: AgentMetrics
    # Both saved turns, so the page can replace its optimistic bubble.
    user_message: ChatMessageRead
    message: ChatMessageRead


# --- the proactive check (AI_PLAN.md §8) ------------------------------------

InterventionAction = Literal[
    "talk_to_coach",
    "try_coping_tool",
    "try_meditation",
    "do_check_in",
    "write_journal",
    "dismissed",
    "feedback_only",
]


class InterventionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    trigger_type: str
    risk_score: float | None
    message: str
    suggested_actions: list[str]
    was_acknowledged: bool | None
    acknowledged_at: datetime | None
    action_taken: str | None
    was_helpful: bool | None
    created_at: datetime


class RiskSignalRead(BaseModel):
    type: str
    severity: str
    weight: float
    description: str


class ProactiveCheckResponse(BaseModel):
    """The Edge Function's three shapes: an unanswered check-in
    (`is_existing`), a new one (`risk_signals`, `risk_score`), or none
    (`risk_score`, `signals_detected`)."""

    needs_intervention: bool
    intervention: InterventionRead | None = None
    is_existing: bool | None = None
    risk_signals: list[RiskSignalRead] | None = None
    risk_score: float | None = None
    signals_detected: int | None = None


class InterventionUpdate(_Request):
    """What the user did with a check-in. Sending it marks the check-in answered."""

    action_taken: InterventionAction | None = None
    was_helpful: bool | None = None


# --- the user's own model (AI_PLAN.md §6a) -----------------------------------


class OwnModelIn(_Request):
    base_url: str = Field(min_length=9, max_length=300)
    # Leave out to keep the stored key; only allowed for the same address.
    api_key: str | None = Field(None, max_length=500)
    chat_model: str = Field(min_length=1, max_length=200)
    transcribe_model: str | None = Field(None, max_length=200)


class OwnModelCheck(BaseModel):
    key: str
    label: str
    required: bool
    ok: bool
    detail: str


class OwnModelSettings(BaseModel):
    mode: Literal["shared", "own"]
    # False when the server has no AI_KEYS_SECRET: the card says own models
    # aren't available instead of offering a form that can't save.
    available: bool
    base_url: str | None = None
    key_hint: str | None = None  # the key's last four characters, never the key
    chat_model: str | None = None
    transcribe_model: str | None = None
    checked_at: datetime | None = None
    test_report: list[OwnModelCheck] = []


class OwnModelTest(BaseModel):
    passed: bool
    checks: list[OwnModelCheck]


class ActivityCall(BaseModel):
    """One of the user's own AI calls, as the AI Observability page lists it."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    function_name: str
    tools_called: list[Any] | None
    response_time_ms: int | None
    error_message: str | None
    created_at: datetime


class ActivityCheckIn(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    trigger_type: str
    message: str
    created_at: datetime


class AIActivity(BaseModel):
    """The AI Observability page: the user's own calls and check-ins only."""

    calls: list[ActivityCall]  # the latest 50
    check_ins: list[ActivityCheckIn]  # the latest 10 from the coach
    calls_this_week: int
    calls_last_week: int
    chat_messages_this_week: int

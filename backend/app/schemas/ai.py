"""Bodies for /ai/*. Response fields keep the names the Edge Functions
returned, so the components read them unchanged."""

import uuid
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

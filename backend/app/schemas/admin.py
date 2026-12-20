"""What the admin screens read (#27). Totals and breakdowns across all users,
never one user's rows: the screens only ever showed aggregates."""

import uuid
from datetime import date, datetime

from pydantic import BaseModel


class UsageStats(BaseModel):
    total_users: int
    total_check_ins: int
    total_goals: int
    total_journals: int
    total_ai_calls: int


class AIStats(BaseModel):
    total_calls: int
    avg_response_ms: int  # over the calls that recorded a time
    error_rate: float  # percent of calls with an error_message
    calls_today: int  # since midnight in the admin's time zone
    calls_this_week: int  # the last 7 days
    tool_usage: dict[str, int]


class InterventionStats(BaseModel):
    total: int
    by_type: dict[str, int]


class RecentError(BaseModel):
    id: uuid.UUID
    function_name: str
    error_message: str
    model_used: str | None
    response_time_ms: int | None
    created_at: datetime


class LevelCount(BaseModel):
    level: int
    count: int


class StreakBucket(BaseModel):
    label: str
    min: int
    max: int | None  # None: no upper end
    count: int


class UserStats(BaseModel):
    total_users: int
    avg_streak: int
    max_streak: int
    avg_level: float
    total_check_ins: int
    total_achievements: int
    level_distribution: list[LevelCount]  # the lowest 10 levels anyone has
    streak_distribution: list[StreakBucket]


class NamedCount(BaseModel):
    name: str
    count: int


class HourCount(BaseModel):
    start: datetime  # the bucket is [start, start + 1 h)
    calls: int


class ModelUse(BaseModel):
    model: str  # as logged, old values (cerebras-..., sarvam-...) included
    calls: int
    avg_latency_ms: int  # over the calls that recorded a time
    tokens: int


class AIAnalytics(BaseModel):
    total_calls: int
    avg_latency_ms: int
    p50_ms: int
    p95_ms: int
    p99_ms: int
    calls_by_hour: list[HourCount]  # the last 24 hours, oldest first
    calls_last_hour: int
    calls_last_12h: int
    calls_previous_12h: int
    functions: list[NamedCount]  # the 5 most used
    tools: list[NamedCount]  # the 8 most used
    models: list[ModelUse]  # most calls first
    input_tokens: int
    output_tokens: int


class RiskBucket(BaseModel):
    label: str
    count: int


class DayCount(BaseModel):
    day: date  # in the admin's time zone
    count: int


class RecentIntervention(BaseModel):
    """What the Recent Interventions list shows: never the message or the user."""

    id: uuid.UUID
    trigger_type: str
    risk_score: float | None
    was_acknowledged: bool
    was_helpful: bool | None
    action_taken: str | None
    created_at: datetime


class InterventionsReport(BaseModel):
    total: int
    acknowledged: int
    helpful: int
    not_helpful: int
    no_feedback: int
    avg_minutes_to_acknowledge: int
    avg_risk_score: float  # over the interventions with a score
    risk_distribution: list[RiskBucket]
    per_day: list[DayCount]  # the last 14 days, oldest first
    by_type: list[NamedCount]
    by_action: list[NamedCount]  # the 6 most common; "no action" when none was taken
    recent: list[RecentIntervention]  # the latest 20

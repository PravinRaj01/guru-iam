"""What the admin screens read (#27). Totals and breakdowns across all users,
never one user's rows: the screens only ever showed aggregates."""

from datetime import datetime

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
    function_name: str
    error_message: str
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

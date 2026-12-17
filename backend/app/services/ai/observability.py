"""The `ai_observability_logs` row each AI request writes, and the per-user
limits counted from those rows (AI_PLAN.md §9).

Serverless instances share no memory, so the limits count the rows the
requests already write (gg-portfolio's `chat_throttle.py`, without a separate
table). Rows are added to the caller's session; the caller commits, also when
the request is about to fail, so failures are logged too.
"""

import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ai import AIObservabilityLog
from app.services.ai.scrub import scrub_text
from app.services.llm_gateway import AllProvidersFailed, Completion, ErrorKind

SUMMARY_CHARS = 200


def clip(text: str | None, limit: int = SUMMARY_CHARS) -> str | None:
    """A short, scrubbed summary for the log (never the whole entry)."""
    if not text:
        return None
    text = scrub_text(" ".join(text.split()))
    return text if len(text) <= limit else text[: limit - 1] + "…"


def fallback_summary(completion: Completion) -> str | None:
    """The attempts that failed before the answer, e.g. "groq:...: rate-limit
    (HTTP 429)". Unkeyed providers are left out: they'd be on every row."""
    tried = [a for a in completion.failed_before if a.kind != ErrorKind.NOT_CONFIGURED]
    return "; ".join(str(a) for a in tried) or None


def record(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    function_name: str,
    started: float,
    completion: Completion | None = None,
    error: BaseException | None = None,
    input_summary: str | None = None,
    response_summary: str | None = None,
    tools_called: list[Any] | None = None,
    tool_results: dict[str, Any] | None = None,
    router_category: str | None = None,
    router_heuristic: str | None = None,
    intervention_type: str | None = None,
) -> AIObservabilityLog:
    """Adds one log row to the session. `started` is `time.monotonic()` taken
    when the request began. `error` is set only when the request itself failed:
    a fallback that answered isn't an error and goes in `fallback_from`."""
    row = AIObservabilityLog(
        user_id=user_id,
        function_name=function_name,
        input_summary=input_summary,
        response_summary=response_summary,
        tools_called=tools_called or [],
        tool_results=tool_results or {},
        response_time_ms=int((time.monotonic() - started) * 1000),
        intervention_triggered=intervention_type is not None,
        intervention_type=intervention_type,
        router_category=router_category,
        router_heuristic=router_heuristic,
    )
    if completion is not None:
        row.model_used = completion.label
        row.input_tokens = completion.prompt_tokens or None
        row.output_tokens = completion.completion_tokens or None
        row.fallback_from = fallback_summary(completion)
    if error is not None:
        row.error_message = str(error)[:1000] or type(error).__name__
        if isinstance(error, AllProvidersFailed):
            row.fallback_from = row.error_message
    db.add(row)
    return row


# --- per-user limits --------------------------------------------------------


@dataclass(frozen=True)
class Limit:
    count: int
    window: timedelta


CHAT_FUNCTIONS = ("chat-with-ai",)
CHAT_LIMITS = (Limit(10, timedelta(minutes=1)), Limit(200, timedelta(days=1)))
FEATURE_LIMITS = (Limit(30, timedelta(hours=1)),)

LIMITED_MESSAGE = "The AI coach is taking a breather. Please try again in a little while."


async def recent_count(
    db: AsyncSession, user_id: uuid.UUID, function_names: tuple[str, ...], since: datetime
) -> int:
    count = await db.scalar(
        select(func.count())
        .select_from(AIObservabilityLog)
        .where(
            AIObservabilityLog.user_id == user_id,
            AIObservabilityLog.function_name.in_(function_names),
            AIObservabilityLog.created_at > since,
        )
    )
    return count or 0


async def enforce_limits(
    db: AsyncSession,
    user_id: uuid.UUID,
    function_names: tuple[str, ...],
    limits: tuple[Limit, ...],
    message: str = LIMITED_MESSAGE,
) -> None:
    """Raises 429 when the user has used any of `limits` up on these functions."""
    now = datetime.now(UTC)
    for limit in limits:
        if await recent_count(db, user_id, function_names, now - limit.window) >= limit.count:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=message,
                headers={"Retry-After": str(int(limit.window.total_seconds()))},
            )

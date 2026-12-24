"""POST /ai/chat: the AI coach (AI_PLAN.md §6). Replaces the `chat-with-ai`
Edge Function, which ran with `verify_jwt = false` and took the conversation
history from the browser.

- The server reads the history itself: the last messages of the user's own
  conversation (404 for anyone else's).
- The user's message, the reply, any writes the tools made and the log row
  are saved in one transaction once the reply is ready. When no AI is set up,
  nothing is saved but the log row, and the route answers 503.
- Limits: 10 messages a minute and 200 a day per user, counted from the log.
"""

import time
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select

from app.api.deps import CurrentUser, DbSession, use_own_model
from app.models.chat import ChatMessage, Conversation
from app.models.profile import Profile
from app.schemas.ai import AgentMetrics, ChatRequest, ChatResponse
from app.schemas.chat import ChatMessageRead
from app.services import tracing
from app.services.ai import agent, observability, safety
from app.services.ai.confirm import PENDING_KEY
from app.services.ai.observability import clip
from app.services.ai.tools.registry import TOOLS, ToolUse
from app.services.llm_gateway import AINotConfigured

# Every route here runs on the user's own model when they have one (§6a).
router = APIRouter(prefix="/ai", tags=["ai"], dependencies=[Depends(use_own_model)])

FUNCTION_NAME = "chat-with-ai"  # the Edge Function's name, so the admin pages keep working
NOT_CONFIGURED = "AI isn't set up on this server."
# Arguments that hold the user's own writing: the log keeps only their length.
_TEXT_ARGS = {"content", "new_content", "notes", "description", "new_description"}


def _logged_args(arguments: dict[str, Any]) -> dict[str, Any]:
    return {
        key: f"{len(value)} chars" if key in _TEXT_ARGS and isinstance(value, str) else
        clip(value, 60) if isinstance(value, str) else value
        for key, value in arguments.items()
    }  # fmt: skip


def _tool_log(uses: list[ToolUse]) -> dict[str, Any]:
    """Arguments and outcomes, never results: they can hold journal text (§9)."""
    return {
        "calls": [
            {"tool": u.name, "args": _logged_args(u.arguments), "ok": u.ok, "cached": u.cached}
            for u in uses
        ]
    }


def _metrics(turn: agent.ChatTurn) -> AgentMetrics:
    kinds = [TOOLS[name].kind for name in turn.tools_used if name in TOOLS]
    return AgentMetrics(
        autonomy_score=len(turn.uses),
        tool_iterations=turn.steps,
        read_tools=sum(k == "read" for k in kinds),
        write_tools=sum(k in ("write", "destructive") for k in kinds),
        crisis_detected=turn.crisis,
        router_category=turn.route,
        model_used=turn.model_label,
        router_latency_ms=turn.router_ms,
        language=turn.language,
    )


@router.post("/chat", response_model=ChatResponse)
async def chat(payload: ChatRequest, current_user: CurrentUser, db: DbSession) -> ChatResponse:
    # Read once: a rollback below expires loaded rows, the user's included.
    user_id = current_user.id
    await observability.enforce_limits(
        db, user_id, observability.CHAT_FUNCTIONS, observability.CHAT_LIMITS
    )
    conversation = await db.scalar(
        select(Conversation).where(
            Conversation.id == payload.conversation_id, Conversation.user_id == user_id
        )
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found")
    message = safety.sanitize_input(payload.message, agent.MESSAGE_CHARS)
    if not message:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="The message is empty."
        )

    recent = await db.scalars(
        select(ChatMessage)
        .where(ChatMessage.conversation_id == conversation.id)
        .order_by(ChatMessage.created_at.desc(), ChatMessage.id.desc())
        .limit(agent.HISTORY_MESSAGES)
    )
    history = list(reversed(list(recent)))
    profile = await db.get(Profile, user_id)
    received_at = datetime.now(UTC)
    started = time.monotonic()

    async with tracing.trace("ai.chat", tags=["chat"]) as trace:
        try:
            turn = await agent.run(db, user_id, profile, history, message)
        except AINotConfigured as exc:
            await db.rollback()
            observability.record(
                db,
                user_id=user_id,
                function_name=FUNCTION_NAME,
                started=started,
                error=exc,
                input_summary=clip(message, 100),
            )
            await db.commit()
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=NOT_CONFIGURED
            ) from None
        trace.tag(f"route:{turn.route}", f"lang:{turn.language}")
        if turn.crisis:
            trace.tag("crisis")

    response_ms = int((time.monotonic() - started) * 1000)
    metrics = _metrics(turn)
    metadata: dict[str, Any] = {
        "tools_used": turn.tools_used,
        "done_tools": turn.done_tools,
        "pages": turn.pages,
        "response_time_ms": response_ms,
        "agent_metrics": metrics.model_dump(),
    }
    if turn.pending is not None:
        metadata[PENDING_KEY] = turn.pending

    user_row = ChatMessage(
        user_id=user_id,
        conversation_id=conversation.id,
        role="user",
        content=message,
        metadata_={},
        created_at=received_at,
    )
    reply_row = ChatMessage(
        user_id=user_id,
        conversation_id=conversation.id,
        role="assistant",
        content=turn.reply,
        metadata_=metadata,
        # Never the same instant as the user's turn: the list sorts by time.
        created_at=max(datetime.now(UTC), received_at + timedelta(milliseconds=1)),
    )
    db.add_all([user_row, reply_row])
    conversation.updated_at = func.now()

    row = observability.record(
        db,
        user_id=user_id,
        function_name=FUNCTION_NAME,
        started=started,
        completion=turn.completion,
        error=turn.failure,
        input_summary=clip(message, 100),
        response_summary=clip(turn.reply),
        tools_called=turn.tools_used,
        tool_results=_tool_log(turn.uses),
        router_category=turn.route,
        router_heuristic=turn.heuristic,
        intervention_type=turn.intervention_type,
    )
    row.model_used = turn.model_label
    row.input_tokens = turn.prompt_tokens or None
    row.output_tokens = turn.completion_tokens or None
    await db.commit()
    await db.refresh(user_row)
    await db.refresh(reply_row)

    return ChatResponse(
        response=turn.reply,
        tools_used=turn.tools_used,
        response_time_ms=response_ms,
        agent_metrics=metrics,
        user_message=ChatMessageRead.model_validate(user_row),
        message=ChatMessageRead.model_validate(reply_row),
    )

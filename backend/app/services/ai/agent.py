"""One coach request, Layers 0 to 3 and the post-processing (AI_PLAN.md §3).

    Layer 0  crisis phrases; a crisis is escalated here, whatever the model does
    Layer 1  a pending confirmation, answered without a model; else the router
    Layer 2  the language
    Layer 3  chat route: one call, no tools; other routes: the tool loop
    after    strip tool leaks; a reply from tool results if every model failed;
             the crisis lines under the reply

The tool loop follows Synapsed's `chat_agent.run()`: at most MAX_STEPS rounds
of tool calls, then one call without tools; repeated calls come from a cache;
a tool that fails twice is off for the rest of the request. A model that asks
the user to reply yes without calling the tool gets one more step to call it,
so the yes has a held action to run (#57). Nothing here commits: the route
saves everything in one transaction.
"""

import json
import logging
import uuid
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.chat import ChatMessage
from app.models.profile import Profile
from app.services import llm_gateway
from app.services.ai import confirm, output, prompts, router, safety
from app.services.ai.features import days_sober
from app.services.ai.language import Language, detect_language, prompt_addition, text_language
from app.services.ai.tools import actions, support
from app.services.ai.tools.base import ToolContext
from app.services.ai.tools.registry import TOOLS, ToolRunner, ToolUse, tools_for
from app.services.llm_gateway import (
    AINotConfigured,
    AllProvidersFailed,
    Completion,
    Deadline,
    OwnModelFailed,
)

logger = logging.getLogger(__name__)

MAX_STEPS = 4
MESSAGE_CHARS = 2000
HISTORY_MESSAGES = 10
HISTORY_CHARS = 1500
CHAT_MAX_TOKENS = 700
TOOLS_MAX_TOKENS = 1000

FINAL_NOTE = (
    "That's all the looking up for this answer. Reply to the user now, using only the "
    "results above."
)
HOLD_NOTE = (
    "You asked the user to reply yes to delete or change something, but you haven't called "
    "the delete or edit tool, so nothing is waiting for their yes and it would change nothing. "
    "If you know which item they mean, call that tool now: it changes nothing until they reply "
    "yes. If you don't know which item, ask which one, without asking them to reply yes."
)
CLAIM_NOTE = (
    "Nothing has been saved, as the tool's result says. Don't tell the user anything was "
    "created, set up, saved or logged. If it is waiting for their yes, ask them to reply yes; "
    "otherwise say in one or two sentences what you still need from them."
)
CONFIRM_FAILED = "That didn't go through, so nothing was changed. Ask me again in a moment."
# What a write tool's result says when it went through (tools/actions.py).
DONE_KEYS = ("created", "saved", "completed", "updated", "logged", "done")


@dataclass
class ChatTurn:
    reply: str
    route: str
    route_source: str
    heuristic: str | None
    language: Language
    crisis: bool
    router_ms: int = 0
    steps: int = 0
    uses: list[ToolUse] = field(default_factory=list)
    completion: Completion | None = None  # the call that wrote the reply
    prompt_tokens: int = 0
    completion_tokens: int = 0
    pending: dict[str, Any] | None = None
    intervention_type: str | None = None
    failure: AllProvidersFailed | None = None  # every model failed: the reply is built in code

    @property
    def tools_used(self) -> list[str]:
        return [u.name for u in self.uses]

    @property
    def done_tools(self) -> list[str]:
        """The write tools that changed something, once each and in order: the
        app shows a button under the reply for what they made (#270). A call
        that failed, was refused, or is waiting for a yes isn't one."""
        done: list[str] = []
        for use in self.uses:
            if use.ok and any(use.result.get(key) is True for key in DONE_KEYS):
                if use.name not in done:
                    done.append(use.name)
        return done

    @property
    def pages(self) -> list[str]:
        """The pages the coach put a button to (show_app_page, #280), or that
        a tool pointed to (schedule_reminder's Settings, #286), once each and in
        order."""
        pages: list[str] = []
        for use in self.uses:
            page = use.result.get("page") if use.ok else None
            if isinstance(page, str) and page not in pages:
                pages.append(page)
        return pages

    @property
    def model_label(self) -> str:
        return self.completion.label if self.completion else "fallback-static"

    def count(self, completion: Completion | None) -> None:
        if completion is not None:
            self.prompt_tokens += completion.prompt_tokens
            self.completion_tokens += completion.completion_tokens


def _tier(language: Language) -> str:
    return "en" if language == "en" else "regional"


def _system(
    profile: Profile | None, language: Language, crisis: bool, message: str
) -> dict[str, str]:
    text = prompts.coach_system(
        # Both are typed by the user, so they're cleaned like any other input.
        name=safety.sanitize_input(profile.pseudonym if profile else None, 40) or None,
        days=days_sober(profile),
        addiction=safety.sanitize_input(profile.addiction_type if profile else None, 40) or None,
        level=profile.level if profile else 1,
    )
    if crisis:
        text += prompts.COACH_CRISIS
    return {"role": "system", "content": text + prompt_addition(language, message)}


def _history(history: list[ChatMessage]) -> list[dict[str, Any]]:
    """The last turns as plain text. User turns are cleaned again: older rows
    were saved by the page, before the server checked them."""
    turns = []
    for message in history[-HISTORY_MESSAGES:]:
        if message.role == "user":
            content = safety.sanitize_input(message.content, HISTORY_CHARS)
        elif message.role == "assistant":
            content = message.content[:HISTORY_CHARS]
        else:
            continue
        if content:
            turns.append({"role": message.role, "content": content})
    return turns


def _assistant_turn(completion: Completion) -> dict[str, Any]:
    return {
        "role": "assistant",
        "content": completion.text or None,
        "tool_calls": [
            {
                "id": call.id,
                "type": "function",
                "function": {
                    "name": call.name,
                    "arguments": call.raw_arguments or json.dumps(call.arguments),
                },
                # Gemini refuses the next turn without its thought_signature.
                **({"extra_content": call.extra} if call.extra else {}),
            }
            for call in completion.tool_calls
        ],
    }


def plain_messages(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The conversation without tool-call turns, for a call that offers no
    tools: Groq answers 400 to tool messages then (Synapsed)."""
    plain: list[dict[str, Any]] = []
    for message in messages:
        if message["role"] == "assistant" and message.get("tool_calls"):
            asked = ", ".join(c["function"]["name"] for c in message["tool_calls"])
            plain.append({"role": "assistant", "content": f"(looked up: {asked})"})
        elif message["role"] == "tool":
            plain.append(
                {"role": "user", "content": f"Lookup result (data):\n{message['content']}"}
            )
        else:
            plain.append(message)
    return plain


async def run(
    db: AsyncSession,
    user_id: uuid.UUID,
    profile: Profile | None,
    history: list[ChatMessage],
    message: str,
) -> ChatTurn:
    """Answers `message` (already sanitised). `history` is the conversation so
    far, oldest first. Raises AINotConfigured; every other model failure gives
    a reply built in code."""
    deadline = Deadline()
    language = detect_language(message, profile.preferred_language if profile else None)
    crisis = bool(safety.detect_crisis(message))
    ctx = ToolContext(
        db,
        user_id,
        profile,
        language,
        user_texts=[m.content for m in history if m.role == "user"] + [message],
    )

    # Layer 1a: a yes to the coach's last question runs the pending action.
    pending = confirm.pending_from(history)
    if pending is not None and not crisis and confirm.is_affirmative(message):
        turn = await _confirmed(ctx, history, message, pending, deadline)
    else:
        if not crisis:
            ctx.answered = confirm.answered_question(history, message)
        decision = await router.classify(
            message,
            previous_reply=history[-1].content
            if history and history[-1].role == "assistant"
            else None,
            crisis=crisis,
            deadline=deadline,
        )
        turn = ChatTurn(
            reply="",
            route=decision.route,
            route_source=decision.source,
            heuristic=decision.heuristic,
            language=language,
            crisis=crisis,
            router_ms=decision.latency_ms,
        )
        turn.count(decision.completion)
        if crisis:  # Layer 0 escalates whatever the model does next
            await support.escalate(ctx, "keyword_detected", "high")

        messages = [
            _system(profile, language, crisis, message),
            *_history(history),
            {"role": "user", "content": message},
        ]
        try:
            if decision.route == "chat":
                messages[0]["content"] += prompts.COACH_NO_TOOLS
                completion = await llm_gateway.complete(
                    messages,
                    llm_gateway.chain(f"chat_{_tier(language)}"),
                    max_tokens=CHAT_MAX_TOKENS,
                    temperature=0.7,
                    deadline=deadline,
                )
                turn.completion = completion
                turn.count(completion)
            else:
                await _tool_loop(turn, ctx, messages, deadline)
            turn.reply = output.sanitize_output(turn.completion.text if turn.completion else "")
        except AllProvidersFailed as exc:
            turn.failure = exc
            turn.completion = None
        except AINotConfigured:
            if not crisis:
                raise
            # Someone in crisis still gets the lines, AI or not.
            turn.completion = None

    texts = text_language(language, message)  # Tanglish reads English, not Tamil script
    if not turn.reply:
        if turn.crisis:
            turn.reply = safety.CRISIS_OPENING[texts]
        elif ctx.pending is not None:
            turn.reply = confirm.question(ctx.pending, texts)
        else:
            # Their own model failing is said, with where to fix it (AI_PLAN.md
            # §6a); someone struggling still gets coping steps either way.
            note = turn.failure.user_message if isinstance(turn.failure, OwnModelFailed) else None
            turn.reply = output.fallback_reply(turn.uses, turn.route, texts, failure_note=note)
    if ctx.pending is not None and not confirm.asks_to_confirm(turn.reply, ctx.pending):
        # A held action only runs on a yes, so the turn must end by asking for
        # it, whatever the model wrote (#42).
        turn.reply = f"{turn.reply}\n\n{confirm.question(ctx.pending, texts)}"
    if ctx.crisis_escalated or safety.asks_for_helpline(message):
        turn.reply = f"{turn.reply}\n\n{safety.crisis_resources(texts)}"
    turn.pending = ctx.pending
    turn.intervention_type = ctx.intervention_type
    turn.crisis = turn.crisis or ctx.crisis_escalated
    return turn


async def _tool_loop(
    turn: ChatTurn, ctx: ToolContext, messages: list[dict[str, Any]], deadline: Deadline
) -> None:
    tools = tools_for(turn.route)
    runner = ToolRunner(ctx, tools)
    turn.uses = runner.uses
    schemas = [t.schema() for t in tools]
    tier = _tier(turn.language)
    entries = llm_gateway.chain(f"tools_{tier}")
    if turn.route == "support" and tier == "regional":
        # Someone with a craving shouldn't wait out a slow SEA-LION: after this,
        # gpt-oss-120b (next in the chain) answers (#79).
        deadline.limit_provider("sealion", settings.ai_sealion_support_seconds)

    async def call(choice: str | None) -> Completion:
        offer = choice is not None
        completion = await llm_gateway.complete(
            messages if offer else plain_messages(messages),
            entries,
            tools=schemas if offer else None,
            tool_choice=choice,
            max_tokens=TOOLS_MAX_TOKENS,
            temperature=0.3,
            deadline=deadline,
        )
        turn.completion = completion
        turn.count(completion)
        return completion

    async def steps(completion: Completion) -> bool:
        """Runs the model's tool calls until it answers. False when it ran out
        of steps and the answer was asked for without tools."""
        while completion.tool_calls:
            if turn.steps >= MAX_STEPS:
                messages.append({"role": "user", "content": FINAL_NOTE})
                await call(None)
                return False
            turn.steps += 1
            messages.append(_assistant_turn(completion))
            for tool_call in completion.tool_calls:
                result = await runner.run(tool_call.name, tool_call.arguments)
                messages.append({"role": "tool", "tool_call_id": tool_call.id, "content": result})
            completion = await call("auto")
        return True

    # Data and action answers must come from a lookup, as before.
    if not await steps(await call("required" if turn.route in ("data", "action") else "auto")):
        return
    answer = turn.completion
    if answer is None or turn.steps >= MAX_STEPS:
        return
    false_claim = _claims_unsaved_write(turn, answer.text)
    if false_claim:
        # A write didn't go through (or waits for a yes), yet the reply says it
        # did (#281).
        note = CLAIM_NOTE
    elif (
        ctx.pending is None
        and confirm.HOLDING_TOOLS & {t.name for t in tools}
        and confirm.asks_yes_to_delete_or_change(answer.text)
    ):
        # It asked for a yes without calling the tool: nothing is held, so the
        # yes would have nothing to run (#57).
        note = HOLD_NOTE
    else:
        return
    # One more step, once.
    messages.append({"role": "assistant", "content": answer.text})
    messages.append({"role": "user", "content": note})
    try:
        await steps(await call("auto"))
    except AllProvidersFailed:
        # Keep a yes-question: a yes to it still reaches the tool on the next
        # turn (confirm.answered_question). A false claim is never sent; the
        # reply is built in code from the tool results instead.
        turn.completion = None if false_claim else answer
        return
    if false_claim and turn.completion and _claims_unsaved_write(turn, turn.completion.text):
        turn.completion = None


def _claims_unsaved_write(turn: ChatTurn, reply: str) -> bool:
    """A write tool ran this turn, none went through, and the reply says
    something was saved."""
    wrote = any(TOOLS[u.name].kind == "write" for u in turn.uses if u.name in TOOLS)
    return wrote and not turn.done_tools and confirm.claims_saved(reply)


async def _confirmed(
    ctx: ToolContext,
    history: list[ChatMessage],
    message: str,
    pending: dict[str, Any],
    deadline: Deadline,
) -> ChatTurn:
    """Runs the confirmed action; the model only words the reply, and a fixed
    reply stands in when no model answers."""
    try:
        async with ctx.db.begin_nested():
            result = await actions.apply_pending(ctx, pending)
    except Exception:  # as the tool runner does: the savepoint undid it, the reply says so
        logger.exception("Confirmed action %s failed", pending.get("tool"))
        result = {"done": False, "note": CONFIRM_FAILED}
    name = str(pending.get("tool"))
    turn = ChatTurn(
        reply="",
        route="action",
        route_source="confirmation",
        heuristic=None,
        language=ctx.language,
        crisis=False,
        uses=[ToolUse(name, {"confirmed": True}, bool(result["done"]), False, result)]
        if name in TOOLS
        else [],
    )
    system = _system(ctx.profile, ctx.language, False, message)
    system["content"] += prompts.COACH_NO_TOOLS
    system["content"] += prompts.COACH_CONFIRMED.format(result=result["note"])
    try:
        completion = await llm_gateway.complete(
            [system, *_history(history), {"role": "user", "content": message}],
            llm_gateway.chain(f"chat_{_tier(ctx.language)}"),
            max_tokens=CHAT_MAX_TOKENS,
            temperature=0.5,
            deadline=deadline,
        )
        turn.completion = completion
        turn.count(completion)
        turn.reply = output.sanitize_output(completion.text)
    except AllProvidersFailed as exc:
        turn.failure = exc
    if not turn.reply:
        turn.reply = result["note"]
    return turn

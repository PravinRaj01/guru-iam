"""One way to call the AI providers and survive their free tiers (AI_PLAN.md §5).

Groq, Gemini (through its OpenAI-compatible endpoint) and SEA-LION all speak the
OpenAI chat-completions dialect, tools included. A request goes down a chain of
`provider:model` entries, read from settings, until one gives a usable answer.

What it borrows:
- gg-portfolio `ai_gateway.py`: async httpx, a span per provider attempt.
- Synapsed `providers.py`: named chains, 429 cooldown, per-minute budgets, empty
  and cut-off replies count as failures, Gemini's tool-call signatures,
  `failed_before`.
- Bill-a `providers/types.ts`: every failure has a named kind, and the kind
  decides what happens next. A retired model (`model-gone`) or a rejected key
  (`auth`) is logged as a configuration error every time, so a model retiring
  can't silently break a feature again (it broke the coach's router).
- pivotin- `llm/agent.ts`: a JSON reply that fails validation gets one repair
  retry on the same provider before the chain moves on.

Every outgoing message is scrubbed of emails and phone numbers first (§9a).

State (cooldowns, budgets) lives in this process only. On Vercel each instance
has its own, so it's best effort; the chain still falls through on a 429.
"""

import asyncio
import json
import logging
import re
import time
from collections import deque
from collections.abc import Awaitable, Callable
from contextvars import ContextVar
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any

import httpx
from pydantic import BaseModel, ValidationError

from app.core.config import settings
from app.services import tracing
from app.services.ai.scrub import scrub_messages

logger = logging.getLogger(__name__)

DEFAULT_TIMEOUT = 20.0
# A provider isn't started with less time than this left (or the call's own
# time limit, when that is shorter): it would only be cut off.
MIN_START_SECONDS = 5.0
RATE_LIMIT_COOLDOWN = 30.0
QUOTA_COOLDOWN = 3600.0
COMPLETION_TOKEN_GUESS = 600


# --- failures -------------------------------------------------------------


class ErrorKind(StrEnum):
    RATE_LIMIT = "rate-limit"
    QUOTA_EXHAUSTED = "quota-exhausted"
    OVERLOADED = "overloaded"
    SERVER = "server"
    TIMEOUT = "timeout"
    NETWORK = "network"
    BAD_OUTPUT = "bad-output"
    AUTH = "auth"
    MODEL_GONE = "model-gone"
    BAD_REQUEST = "bad-request"
    TOO_LARGE = "too-large"  # over this model's context or per-request limit
    BLOCKED = "blocked"
    # Skipped without a call:
    NOT_CONFIGURED = "not-configured"
    COOLING_DOWN = "cooling-down"
    BUDGET = "budget"
    NO_TIME = "no-time"
    SLOW = "slow"  # timed out earlier in the request (#63), or its window is up (#79)


# Failures that mean the settings are wrong, not that the provider is busy.
CONFIG_ERRORS = frozenset({ErrorKind.AUTH, ErrorKind.MODEL_GONE})


@dataclass(frozen=True)
class Attempt:
    """One entry of the chain that didn't answer, and why."""

    label: str
    kind: ErrorKind
    detail: str = ""
    ms: int = 0

    def __str__(self) -> str:
        return f"{self.label}: {self.kind}" + (f" ({self.detail})" if self.detail else "")


class AIError(Exception):
    """Base class: the AI couldn't give an answer for this request."""


class AINotConfigured(AIError):
    """No entry in the chain has a key: the route answers 503."""


class AllProvidersFailed(AIError):
    def __init__(self, attempts: list[Attempt]):
        super().__init__("; ".join(str(a) for a in attempts) or "no provider answered")
        self.attempts = attempts

    @property
    def quota_exhausted(self) -> bool:
        """Every entry that was tried had used up its daily free quota."""
        tried = [a for a in self.attempts if a.kind != ErrorKind.NOT_CONFIGURED]
        return bool(tried) and all(a.kind == ErrorKind.QUOTA_EXHAUSTED for a in tried)

    @property
    def user_message(self) -> str:
        if self.quota_exhausted:
            # Groq's day frees up request by request, so "later" is true; the
            # user's own model has no shared limit (#43).
            return (
                "Today's free AI quota is used up. It comes back gradually over the day, "
                "so try again later, or use your own model in Settings → AI model."
            )
        return "AI is busy right now. Please try again in a minute."


class OwnModelFailed(AllProvidersFailed):
    """The user's own model didn't answer. Nothing else is tried: their text must
    not reach the shared providers (AI_PLAN.md §6a)."""

    @property
    def user_message(self) -> str:
        reason = self.attempts[0].detail or self.attempts[0].kind if self.attempts else "no answer"
        return f"Your model didn't answer ({reason}). Check Settings → AI model."


class NoOwnTranscription(OwnModelFailed):
    """The user's own model has no transcription model, so voice input can't
    run: the shared Whisper would get their audio."""

    def __init__(self) -> None:
        super().__init__([])

    @property
    def user_message(self) -> str:
        return (
            "Voice input needs a transcription model. Add one in Settings → AI model, "
            "or switch back to the shared models."
        )


class EndpointRefused(Exception):
    """Raised by the own-model sender when the user's address may not be called
    (not https, or it resolves to a private address). The message is for the user."""


class _Failure(Exception):
    def __init__(self, kind: ErrorKind, detail: str = "", retry_after: float | None = None):
        super().__init__(detail)
        self.kind, self.detail, self.retry_after = kind, detail, retry_after


# --- providers and chains -------------------------------------------------


class Budget:
    """Sliding one-minute window of requests and tokens (Synapsed)."""

    def __init__(
        self, rpm: int | None, tpm: int | None, clock: Callable[[], float] = time.monotonic
    ):
        self.rpm, self.tpm, self._clock = rpm, tpm, clock
        self._events: deque[tuple[float, int]] = deque()

    def _prune(self, now: float) -> None:
        while self._events and now - self._events[0][0] >= 60:
            self._events.popleft()

    def wait_needed(self, tokens: int) -> float:
        now = self._clock()
        self._prune(now)
        events = list(self._events)
        wait = 0.0
        if self.rpm and len(events) >= self.rpm:
            wait = max(wait, 60 - (now - events[len(events) - self.rpm][0]))
        if self.tpm:
            used = sum(t for _, t in events)
            for stamp, t in events:
                if used + tokens <= self.tpm:
                    break
                used -= t
                wait = max(wait, 60 - (now - stamp))
        return max(wait, 0.0)

    def record(self, tokens: int) -> None:
        now = self._clock()
        self._prune(now)
        self._events.append((now, tokens))

    def settle(self, estimated: int, actual: int) -> None:
        for i in range(len(self._events) - 1, -1, -1):
            stamp, tokens = self._events[i]
            if tokens == estimated:
                self._events[i] = (stamp, actual)
                return


def _groq_extra(model: str) -> dict[str, Any]:
    # gpt-oss reasons before answering; low effort keeps replies fast and
    # leaves max_tokens for the answer (checked live 2026-12-16).
    return {"reasoning_effort": "low"} if model.startswith("openai/gpt-oss") else {}


def _sealion_extra(model: str) -> dict[str, Any]:
    # SEA-LION otherwise spends the whole reply on reasoning (Synapsed).
    return {"chat_template_kwargs": {"enable_thinking": False}}


@dataclass(frozen=True)
class ProviderSpec:
    name: str
    base_url: str
    key_setting: str
    extra_body: Callable[[str], dict[str, Any]]
    json_object: bool  # honours response_format {"type": "json_object"}
    rpm: int | None
    tpm: int | None
    # Whether the free limits above count per model (Groq) or for the whole key.
    budget_per_model: bool = False
    # (model, rpm, tpm) for models whose limits differ from the two above; needs
    # budget_per_model. A tuple, so the spec stays hashable.
    model_limits: tuple[tuple[str, int | None, int | None], ...] = ()

    def limits(self, model: str) -> tuple[int | None, int | None]:
        for name, rpm, tpm in self.model_limits:
            if name == model:
                return rpm, tpm
        return self.rpm, self.tpm

    @property
    def api_key(self) -> str:
        return getattr(settings, self.key_setting) or ""


PROVIDERS: dict[str, ProviderSpec] = {
    # Free tier, per model, for the whole app: 10 requests and 8,000 tokens a
    # minute, and 100 requests a day (Groq's own 429s on 2026-12-17 and -18 for
    # gpt-oss-20b; its rate-limits page lists the same for gpt-oss-120b, and 3
    # requests and 2,000 tokens a minute for gpt-oss-safeguard-20b). The day is a
    # rolling window: a request frees up 24 hours after it was made. The token
    # budgets keep an eighth spare, because they count estimates. Each server
    # instance keeps its own budget, so instances together can still go over:
    # the 429 cooldown covers that.
    "groq": ProviderSpec(
        "groq",
        "https://api.groq.com/openai/v1",
        "groq_api_key",
        _groq_extra,
        True,
        10,
        7000,
        budget_per_model=True,
        model_limits=(("openai/gpt-oss-safeguard-20b", 3, 1750),),
    ),
    # No published free limits: rely on 429s.
    "gemini": ProviderSpec(
        "gemini",
        "https://generativelanguage.googleapis.com/v1beta/openai",
        "google_api_key",
        lambda _model: {},
        True,
        None,
        None,
    ),
    # Trial key: 10 requests/min for the whole app.
    "sealion": ProviderSpec(
        "sealion", "https://api.sea-lion.ai/v1", "sealion_api_key", _sealion_extra, False, 9, None
    ),
}

CHAIN_NAMES = (
    "router",
    "tools_en",
    "chat_en",
    "tools_regional",
    "chat_regional",
    "content",
    "journal",
    "moderation",
)


@dataclass(frozen=True)
class ChainEntry:
    provider: str
    model: str

    @property
    def label(self) -> str:
        return f"{self.provider}:{self.model}"


def parse_chain(raw: str) -> list[ChainEntry]:
    entries: list[ChainEntry] = []
    for item in raw.split(","):
        item = item.strip()
        if not item:
            continue
        provider, _, model = item.partition(":")
        if provider not in PROVIDERS or not model:
            logger.error("AI config error: chain entry %r is not provider:model", item)
            continue
        entries.append(ChainEntry(provider, model))
    return entries


def chain(name: str) -> list[ChainEntry]:
    """The entries of a named chain from settings, e.g. chain("content")."""
    if name not in CHAIN_NAMES:
        raise ValueError(f"unknown chain {name!r}")
    return parse_chain(getattr(settings, f"ai_chain_{name}"))


def is_configured(entries: list[ChainEntry]) -> bool:
    return any(PROVIDERS[e.provider].api_key for e in entries)


# --- the user's own model (AI_PLAN.md §6a, built in PR 5) ------------------


@dataclass(frozen=True)
class OwnModel:
    base_url: str  # https://host/v1, no trailing slash
    api_key: str
    chat_model: str
    json_mode: bool = False
    transcribe_model: str | None = None

    @property
    def label(self) -> str:
        return f"own:{self.chat_model}"  # never the address


_own_model: ContextVar[OwnModel | None] = ContextVar("own_model", default=None)

# Sends a request to a user's endpoint. Registered by the BYOM module, which
# checks the address and pins the connection to it before every call.
OwnModelSender = Callable[[OwnModel, dict[str, Any], float], Awaitable[httpx.Response]]
_own_sender: OwnModelSender | None = None


def use_own_model(model: OwnModel | None) -> None:
    """Sets the own model for the rest of this request (None: the shared chains)."""
    _own_model.set(model)


def current_own_model() -> OwnModel | None:
    return _own_model.get()


def register_own_model_sender(sender: OwnModelSender | None) -> None:
    global _own_sender
    _own_sender = sender


# Sends a recording to a user's endpoint: (model, audio, filename, content type,
# time limit). Registered with the sender above.
OwnTranscriber = Callable[[OwnModel, bytes, str, str, float], Awaitable[httpx.Response]]
_own_transcriber: OwnTranscriber | None = None


def register_own_transcriber(transcriber: OwnTranscriber | None) -> None:
    global _own_transcriber
    _own_transcriber = transcriber


# --- process state, and a seam for tests ----------------------------------

_cooldown_until: dict[str, tuple[float, ErrorKind]] = {}
_budgets: dict[str, Budget] = {}
_transport: httpx.AsyncBaseTransport | None = None
_clock: Callable[[], float] = time.monotonic
_sleep: Callable[[float], Awaitable[None]] = asyncio.sleep


def reset_state() -> None:
    _cooldown_until.clear()
    _budgets.clear()


def set_transport(transport: httpx.AsyncBaseTransport | None) -> None:
    """Tests route every provider call through a fake transport."""
    global _transport
    _transport = transport


def _budget(entry: ChainEntry) -> Budget:
    spec = PROVIDERS[entry.provider]
    key = entry.label if spec.budget_per_model else entry.provider
    budget = _budgets.get(key)
    if budget is None:
        rpm, tpm = spec.limits(entry.model) if spec.budget_per_model else (spec.rpm, spec.tpm)
        budget = _budgets[key] = Budget(rpm, tpm, clock=lambda: _clock())
    return budget


@dataclass
class Deadline:
    """The time one request may spend on model calls (AI_PLAN.md §5)."""

    seconds: float = field(default_factory=lambda: settings.ai_request_budget_seconds)
    started: float = field(default_factory=lambda: _clock())
    # Entries that timed out in this request. One turn makes several calls (tool
    # steps, then the reply); a model that took the whole time limit once is
    # skipped for the rest, so a person isn't made to wait for it twice (#63).
    timed_out: set[str] = field(default_factory=set)
    # Per provider: when its calls must end in this request. A provider past it
    # is skipped, and its calls are cut off there (#79).
    windows: dict[str, float] = field(default_factory=dict)

    def remaining(self) -> float:
        return self.seconds - (_clock() - self.started)

    def limit_provider(self, provider: str, seconds: float) -> None:
        """Gives `provider` only the next `seconds` of this request; the next
        entries in the chain answer after that."""
        self.windows[provider] = _clock() + seconds


# --- results ----------------------------------------------------------------


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: dict[str, Any]  # {} when the model sent something that isn't a JSON object
    raw_arguments: str = ""
    extra: dict[str, Any] | None = None  # Gemini's thought_signature, sent back with the call


@dataclass
class Completion:
    text: str
    provider: str
    model: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    latency_ms: int = 0
    failed_before: list[Attempt] = field(default_factory=list)
    tool_calls: list[ToolCall] = field(default_factory=list)
    parsed: Any = None  # the validated model, when a schema was given
    repaired: bool = False  # the JSON needed its repair retry

    @property
    def label(self) -> str:
        return f"{self.provider}:{self.model}"

    @property
    def total_tokens(self) -> int:
        return self.prompt_tokens + self.completion_tokens


# --- reading provider responses ---------------------------------------------

# A 429 is a used-up daily quota only when it names a daily limit. Gemini
# writes "Quota exceeded for metric" for its per-minute limit too, so that
# phrase says nothing (#41). With neither kind named, a long wait means a quota.
_DAY_HINTS = ("per day", "perday", "(rpd)", "(tpd)", "daily")
_MINUTE_HINTS = ("per minute", "perminute", "(rpm)", "(tpm)")
QUOTA_DELAY = 600.0
# Gemini: "Please retry in 43.6s." and "retryDelay": "43s"; Groq: "Please try
# again in 14m24.3s" (or "120ms").
_RETRY_IN = re.compile(r'(?:retry in|try again in|"retrydelay":\s*")\s*([\d.hms]+)', re.I)
_DURATION_PART = re.compile(r"(\d+(?:\.\d+)?)(ms|h|m|s)")
_UNIT_SECONDS = {"h": 3600.0, "m": 60.0, "s": 1.0, "ms": 0.001}
_MODEL_HINTS = (
    "model_not_found",
    "does not exist",
    "is not found",
    "decommissioned",
    "model name is invalid",
    "key_model_access_denied",
)
_BLOCK_HINTS = ("safety", "content_filter", "blocked", "prohibited")


def _error_code(body: Any) -> str:
    """A short code from an error body (never the whole body: it can echo the prompt)."""
    if isinstance(body, list) and body:
        body = body[0]
    if isinstance(body, dict):
        error = body.get("error")
        if isinstance(error, dict):
            code = error.get("code") or error.get("status") or error.get("type")
            if code is not None:
                return str(code)[:60]
    return ""


def _http_detail(response: httpx.Response) -> str:
    """ "HTTP 429 rate_limit_exceeded": the status and the provider's short error
    code, when it adds something."""
    try:
        code = _error_code(response.json())
    except ValueError:
        code = ""
    status = str(response.status_code)
    return f"HTTP {status}" + (f" {code}" if code and code != status else "")


def retry_delay(text: str) -> float | None:
    """The wait, in seconds, that a provider's error body asks for."""
    match = _RETRY_IN.search(text)
    parts = _DURATION_PART.findall(match.group(1)) if match else []
    return sum(float(n) * _UNIT_SECONDS[unit] for n, unit in parts) if parts else None


def _is_daily_quota(lower: str) -> bool:
    if any(h in lower for h in _DAY_HINTS):
        return True
    if any(h in lower for h in _MINUTE_HINTS):
        return False
    delay = retry_delay(lower)
    return delay is not None and delay >= QUOTA_DELAY


def classify_http_error(status: int, text: str) -> ErrorKind:
    lower = text.lower()
    if status == 429:
        return ErrorKind.QUOTA_EXHAUSTED if _is_daily_quota(lower) else ErrorKind.RATE_LIMIT
    if status == 413 or "context_length" in lower or "context window" in lower:
        return ErrorKind.TOO_LARGE  # another model's window may take it
    if status == 404:
        return ErrorKind.MODEL_GONE  # the URL is fixed: a 404 means the model
    if status in (401, 403):
        return ErrorKind.MODEL_GONE if any(h in lower for h in _MODEL_HINTS) else ErrorKind.AUTH
    if status in (400, 422):
        if "tool_use_failed" in lower:
            # Groq: the model wrote a tool call that doesn't parse, or called a
            # tool when none was offered. The model's fault, so try the next one.
            return ErrorKind.BAD_OUTPUT
        if "model" in lower and any(h in lower for h in _MODEL_HINTS):
            return ErrorKind.MODEL_GONE
        if any(h in lower for h in _BLOCK_HINTS):
            return ErrorKind.BLOCKED
        return ErrorKind.BAD_REQUEST
    if status == 503:
        return ErrorKind.OVERLOADED
    if status == 408 or status >= 500:
        return ErrorKind.SERVER
    return ErrorKind.BAD_REQUEST


def _retry_after(response: httpx.Response) -> float | None:
    """The Retry-After header (Groq), else the wait in the body (Gemini sends
    no header)."""
    value = response.headers.get("retry-after", "")
    try:
        if value:
            return float(value)
    except ValueError:
        pass
    return retry_delay(response.text)


def _parse_tool_calls(raw_calls: list[dict[str, Any]]) -> list[ToolCall]:
    calls = []
    for index, raw in enumerate(raw_calls):
        function = raw.get("function") or {}
        raw_arguments = function.get("arguments") or ""
        if isinstance(raw_arguments, dict):  # some servers send an object, not a string
            raw_arguments = json.dumps(raw_arguments)
        try:
            arguments = json.loads(raw_arguments) if raw_arguments else {}
        except json.JSONDecodeError:
            arguments = {}
        extra = raw.get("extra_content")
        calls.append(
            ToolCall(
                raw.get("id") or f"call_{index}",
                function.get("name") or "",
                arguments if isinstance(arguments, dict) else {},
                raw_arguments,
                extra if isinstance(extra, dict) else None,
            )
        )
    return calls


# Gemini's placeholder for a tool call it didn't make itself (another provider
# answered that step); it refuses history tool calls without a signature.
FOREIGN_SIGNATURE = {"google": {"thought_signature": "skip_thought_signature_validator"}}


def _for_provider(messages: list[dict[str, Any]], provider: str) -> list[dict[str, Any]]:
    """Fit earlier tool calls to this provider (Synapsed): Gemini needs a signature
    on every one; the others are sent no `extra_content`, Gemini's own field."""
    if not any(m.get("tool_calls") for m in messages):
        return messages
    fitted = []
    for message in messages:
        if message.get("tool_calls"):
            calls = []
            for call in message["tool_calls"]:
                extra = call.get("extra_content")
                call = {k: v for k, v in call.items() if k != "extra_content"}
                if provider == "gemini":
                    call["extra_content"] = extra or FOREIGN_SIGNATURE
                calls.append(call)
            message = {**message, "tool_calls": calls}
        fitted.append(message)
    return fitted


_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def parse_json_reply(text: str) -> Any:
    """A model's JSON reply, tolerating code fences (Gemma SEA-LION adds them)
    and chatter around the object."""
    cleaned = _FENCE.sub("", text.strip())
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start == -1 or end <= start:
            raise ValueError("the reply contains no JSON object") from None
        try:
            return json.loads(cleaned[start : end + 1])
        except json.JSONDecodeError as exc:
            raise ValueError(f"the reply is not valid JSON: {exc.msg}") from exc


def _validate(text: str, schema: type[BaseModel]) -> BaseModel:
    try:
        return schema.model_validate(parse_json_reply(text))
    except ValidationError as exc:
        problems = "; ".join(
            f"{'.'.join(str(p) for p in e['loc']) or 'reply'}: {e['msg']}" for e in exc.errors()
        )
        raise ValueError(problems[:400]) from None


def _estimate_tokens(
    messages: list[dict[str, Any]], max_tokens: int, tools: list[dict[str, Any]] | None = None
) -> int:
    chars = sum(
        len(m.get("content") or "") if isinstance(m.get("content"), str) else 200 for m in messages
    )
    chars += sum(len(json.dumps(m.get("tool_calls") or "")) for m in messages)
    chars += len(json.dumps(tools)) if tools else 0  # the definitions count as prompt tokens
    return chars // 3 + min(max_tokens, COMPLETION_TOKEN_GUESS)


# --- tracing (never the text unless OPIK_INCLUDE_TEXT) -----------------------


def _span_input(body: dict[str, Any]) -> dict[str, Any]:
    if tracing.include_text():
        out: dict[str, Any] = {"messages": body["messages"]}
    else:
        out = {
            "messages": len(body["messages"]),
            "chars": sum(len(str(m.get("content") or "")) for m in body["messages"]),
        }
    if body.get("tools"):
        out["tools"] = [t.get("function", {}).get("name") for t in body["tools"]]
    return out


def _span_output(completion: Completion) -> dict[str, Any]:
    out: dict[str, Any] = {"chars": len(completion.text)}
    if tracing.include_text():
        out["text"] = completion.text
    if completion.tool_calls:
        out["tool_calls"] = [c.name for c in completion.tool_calls]
    return out


# --- one call ---------------------------------------------------------------


async def _post(url: str, api_key: str, body: dict[str, Any], time_limit: float) -> httpx.Response:
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(time_limit, connect=min(10.0, time_limit)), transport=_transport
    ) as client:
        return await client.post(url, json=body, headers={"Authorization": f"Bearer {api_key}"})


async def _send(
    entry: ChainEntry | OwnModel, body: dict[str, Any], time_limit: float
) -> httpx.Response:
    if isinstance(entry, OwnModel):
        if _own_sender is None:
            raise AINotConfigured("Own models aren't available on this server.")
        return await _own_sender(entry, body, time_limit)
    spec = PROVIDERS[entry.provider]
    return await _post(f"{spec.base_url}/chat/completions", spec.api_key, body, time_limit)


async def _call(
    entry: ChainEntry | OwnModel,
    messages: list[dict[str, Any]],
    *,
    tools: list[dict[str, Any]] | None,
    tool_choice: str | dict[str, Any] | None,
    max_tokens: int,
    temperature: float | None,
    json_mode: bool,
    time_limit: float,
) -> Completion:
    own = isinstance(entry, OwnModel)
    provider = "own" if own else entry.provider
    model = entry.chat_model if own else entry.model
    body: dict[str, Any] = {
        "model": model,
        "messages": messages if own else _for_provider(messages, entry.provider),
        "max_tokens": max_tokens,
    }
    if not own:
        body.update(PROVIDERS[entry.provider].extra_body(model))
    if temperature is not None:
        body["temperature"] = temperature
    if tools:
        body["tools"] = tools
        body["tool_choice"] = tool_choice or "auto"
    supports_json = entry.json_mode if own else PROVIDERS[entry.provider].json_object
    if json_mode and not tools and supports_json:
        body["response_format"] = {"type": "json_object"}

    span = tracing.current_trace().span("llm", type="llm", input=_span_input(body))
    span.set(model=model, provider=provider)
    started = _clock()
    try:
        response = await _send(entry, body, time_limit)
    except EndpointRefused as exc:
        span.fail(exc).end()
        raise _Failure(ErrorKind.NOT_CONFIGURED, str(exc)) from exc
    except httpx.TimeoutException as exc:
        span.fail(exc).end()
        raise _Failure(ErrorKind.TIMEOUT, f"no answer in {time_limit:.0f}s") from exc
    except httpx.HTTPError as exc:
        span.fail(exc).end()
        raise _Failure(ErrorKind.NETWORK, type(exc).__name__) from exc
    latency_ms = int((_clock() - started) * 1000)

    if response.status_code != 200:
        text = response.text
        kind = classify_http_error(response.status_code, text)
        detail = _http_detail(response)
        span.end(metadata={"status_code": response.status_code, "kind": str(kind)})
        raise _Failure(kind, detail, _retry_after(response))

    try:
        data = response.json()
        choice = data["choices"][0]
        message = choice.get("message") or {}
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        span.end(metadata={"kind": "bad-output"})
        raise _Failure(ErrorKind.BAD_OUTPUT, "unreadable response") from exc
    text = (message.get("content") or "").strip()
    tool_calls = [c for c in _parse_tool_calls(message.get("tool_calls") or []) if c.name]
    finish = choice.get("finish_reason")
    if finish == "content_filter":
        span.end(metadata={"kind": "blocked"})
        raise _Failure(ErrorKind.BLOCKED, "blocked by the provider's filter")
    if finish == "length" and not tool_calls:
        span.end(metadata={"kind": "bad-output"})
        raise _Failure(ErrorKind.BAD_OUTPUT, "reply cut off at max_tokens")
    if not text and not tool_calls:
        span.end(metadata={"kind": "bad-output"})
        raise _Failure(ErrorKind.BAD_OUTPUT, f"empty reply (finish: {finish})")

    usage = data.get("usage") or {}
    completion = Completion(
        text=text,
        provider=provider,
        model=model,
        prompt_tokens=int(usage.get("prompt_tokens") or 0),
        completion_tokens=int(usage.get("completion_tokens") or 0),
        latency_ms=latency_ms,
        tool_calls=tool_calls,
    )
    if span.enabled:
        span.end(
            output=_span_output(completion),
            usage={
                "prompt_tokens": completion.prompt_tokens,
                "completion_tokens": completion.completion_tokens,
                "total_tokens": completion.total_tokens,
            },
        )
    return completion


_REPAIR = (
    "Your previous reply could not be used: {problem}. "
    "Reply again with only the JSON object, in the shape that was asked for."
)


async def _call_validated(
    entry: ChainEntry | OwnModel,
    messages: list[dict[str, Any]],
    schema: type[BaseModel],
    deadline: Deadline,
    time_limit: float,
    **kwargs: Any,
) -> Completion:
    """A JSON reply checked against `schema`, with one repair retry (pivotin-)."""
    completion = await _call(entry, messages, json_mode=True, time_limit=time_limit, **kwargs)
    try:
        completion.parsed = _validate(completion.text, schema)
        return completion
    except ValueError as first:
        problem = str(first)
    left = deadline.remaining()
    if left < min(MIN_START_SECONDS, time_limit):
        raise _Failure(ErrorKind.BAD_OUTPUT, f"invalid JSON, no time to repair: {problem}")
    retry = [
        *messages,
        {"role": "assistant", "content": completion.text},
        {"role": "user", "content": _REPAIR.format(problem=problem)},
    ]
    repaired = await _call(entry, retry, json_mode=True, time_limit=min(time_limit, left), **kwargs)
    try:
        repaired.parsed = _validate(repaired.text, schema)
    except ValueError as second:
        raise _Failure(ErrorKind.BAD_OUTPUT, f"invalid JSON after a repair: {second}") from None
    repaired.repaired = True
    repaired.prompt_tokens += completion.prompt_tokens
    repaired.completion_tokens += completion.completion_tokens
    repaired.latency_ms += completion.latency_ms
    return repaired


# --- the chain --------------------------------------------------------------


async def complete(
    messages: list[dict[str, Any]],
    entries: list[ChainEntry],
    *,
    tools: list[dict[str, Any]] | None = None,
    tool_choice: str | dict[str, Any] | None = None,
    max_tokens: int = 800,
    temperature: float | None = None,
    json_mode: bool = False,
    schema: type[BaseModel] | None = None,
    time_limit: float = DEFAULT_TIMEOUT,
    deadline: Deadline | None = None,
    allow_own_model: bool = True,
) -> Completion:
    """Runs the request down `entries` and returns the first usable answer.

    With `tools` the reply may carry `tool_calls` instead of text. With `schema`
    the reply must be JSON that validates; `completion.parsed` holds the model.
    When the user has their own model (and `allow_own_model`), it is the whole
    chain. Raises AINotConfigured, AllProvidersFailed or OwnModelFailed.
    """
    deadline = deadline or Deadline()
    messages = scrub_messages(messages)
    own = _own_model.get() if allow_own_model else None
    kwargs: dict[str, Any] = {
        "tools": tools,
        "tool_choice": tool_choice,
        "max_tokens": max_tokens,
        "temperature": temperature,
    }

    if own is not None:
        try:
            if schema is not None and not tools:
                return await _call_validated(own, messages, schema, deadline, time_limit, **kwargs)
            return await _call(own, messages, json_mode=json_mode, time_limit=time_limit, **kwargs)
        except _Failure as exc:
            logger.warning("Own model failed: %s %s", exc.kind, exc.detail)
            raise OwnModelFailed([Attempt(own.label, exc.kind, exc.detail)]) from None

    if not is_configured(entries):
        raise AINotConfigured("No AI provider is configured for this feature.")

    attempts: list[Attempt] = []
    rejected_providers: set[str] = set()
    trace = tracing.current_trace()
    for entry in entries:
        spec = PROVIDERS[entry.provider]
        if not spec.api_key:
            attempts.append(Attempt(entry.label, ErrorKind.NOT_CONFIGURED))
            continue
        if entry.provider in rejected_providers:
            attempts.append(Attempt(entry.label, ErrorKind.AUTH, "key rejected earlier"))
            continue
        if entry.label in deadline.timed_out:
            attempts.append(Attempt(entry.label, ErrorKind.SLOW, "timed out earlier"))
            continue
        window_end = deadline.windows.get(entry.provider)
        if window_end is not None and window_end - _clock() < min(MIN_START_SECONDS, time_limit):
            attempts.append(Attempt(entry.label, ErrorKind.SLOW, "its time in this request is up"))
            continue
        # Cooldowns are per model: Groq's and Gemini's free limits are counted
        # per model, so one model's 429 doesn't rule out its siblings.
        now = _clock()
        cooling = _cooldown_until.get(entry.label)
        if cooling and cooling[0] > now:
            quota = cooling[1] == ErrorKind.QUOTA_EXHAUSTED
            kind = ErrorKind.QUOTA_EXHAUSTED if quota else ErrorKind.COOLING_DOWN
            attempts.append(Attempt(entry.label, kind, f"cooling down {cooling[0] - now:.0f}s"))
            continue
        left = deadline.remaining()
        if left < min(MIN_START_SECONDS, time_limit):
            attempts.append(Attempt(entry.label, ErrorKind.NO_TIME, f"{max(left, 0):.1f}s left"))
            continue
        estimate = _estimate_tokens(messages, max_tokens, tools)
        budget = _budget(entry)
        wait = budget.wait_needed(estimate)
        max_wait = min(settings.ai_max_budget_wait_seconds, left - MIN_START_SECONDS)
        if wait > max(max_wait, 0):
            attempts.append(Attempt(entry.label, ErrorKind.BUDGET, f"needs a {wait:.0f}s wait"))
            continue
        if wait > 0:
            await _sleep(wait)
        budget.record(estimate)

        call_timeout = min(time_limit, deadline.remaining())
        if window_end is not None:
            call_timeout = min(call_timeout, window_end - _clock())
        started = _clock()
        try:
            if schema is not None and not tools:
                result = await _call_validated(
                    entry, messages, schema, deadline, call_timeout, **kwargs
                )
            else:
                result = await _call(
                    entry,
                    messages,
                    json_mode=json_mode or schema is not None,
                    time_limit=call_timeout,
                    **kwargs,
                )
        except _Failure as exc:
            ms = int((_clock() - started) * 1000)
            attempt = Attempt(entry.label, exc.kind, exc.detail, ms)
            attempts.append(attempt)
            if exc.kind == ErrorKind.RATE_LIMIT:
                _cooldown_until[entry.label] = (
                    _clock() + (exc.retry_after or RATE_LIMIT_COOLDOWN),
                    exc.kind,
                )
            elif exc.kind == ErrorKind.QUOTA_EXHAUSTED:
                # Groq's day is a rolling window: "try again in 14m24s" is when
                # a request frees up (#43). A short wait on a daily quota isn't
                # believed: an hour, as before.
                wait = exc.retry_after or 0
                _cooldown_until[entry.label] = (
                    _clock() + (wait if wait >= 60 else QUOTA_COOLDOWN),
                    exc.kind,
                )
            elif exc.kind == ErrorKind.AUTH:
                rejected_providers.add(entry.provider)
            elif exc.kind == ErrorKind.TIMEOUT:
                deadline.timed_out.add(entry.label)
            if exc.kind in CONFIG_ERRORS:
                logger.error("AI config error: %s", attempt)
            else:
                logger.warning("AI provider failed: %s", attempt)
            if exc.kind == ErrorKind.BAD_REQUEST:
                raise AllProvidersFailed(attempts) from None  # our request is wrong: a bug
            continue

        total = result.total_tokens
        if total:
            budget.settle(estimate, total)
        result.failed_before = attempts
        if trace.enabled:
            trace.meta(provider=result.provider, model=result.model)
            if attempts:
                trace.tag("fallback")
        return result

    raise AllProvidersFailed(attempts)


# --- transcription ---------------------------------------------------------


@dataclass
class Transcription:
    text: str
    model: str
    latency_ms: int
    provider: str = "groq"

    @property
    def label(self) -> str:
        return f"{self.provider}:{self.model}"


async def transcribe(
    audio: bytes, filename: str, content_type: str, *, time_limit: float = 30.0
) -> Transcription:
    """Speech to text with Groq Whisper (AI_TRANSCRIBE_MODEL), or with the
    user's own transcription model when they have one. Audio can't be scrubbed
    before it's transcribed (AI_PLAN.md §9a): the voice button says so.
    Raises AINotConfigured, AllProvidersFailed, OwnModelFailed or
    NoOwnTranscription."""
    own = _own_model.get()
    if own is not None:
        if not own.transcribe_model:
            raise NoOwnTranscription()
        if _own_transcriber is None:
            raise AINotConfigured("Own models aren't available on this server.")
        provider, model = "own", own.transcribe_model
    else:
        if not PROVIDERS["groq"].api_key:
            raise AINotConfigured("Voice transcription isn't set up on this server.")
        provider, model = "groq", settings.ai_transcribe_model
    label = f"{provider}:{model}"
    span = tracing.current_trace().span(
        "transcribe", type="llm", input={"bytes": len(audio), "content_type": content_type}
    )
    span.set(model=model, provider=provider)
    started = _clock()

    def failed(kind: ErrorKind, detail: str) -> AllProvidersFailed:
        attempt = Attempt(label, kind, detail, int((_clock() - started) * 1000))
        if kind in CONFIG_ERRORS:
            logger.error("AI config error: %s", attempt)
        else:
            logger.warning("AI provider failed: %s", attempt)
        # The user's own model gets its own message, pointing at Settings.
        return OwnModelFailed([attempt]) if own is not None else AllProvidersFailed([attempt])

    try:
        if own is not None and _own_transcriber is not None:
            response = await _own_transcriber(own, audio, filename, content_type, time_limit)
        else:
            spec = PROVIDERS["groq"]
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(time_limit, connect=10.0), transport=_transport
            ) as client:
                response = await client.post(
                    f"{spec.base_url}/audio/transcriptions",
                    headers={"Authorization": f"Bearer {spec.api_key}"},
                    data={"model": model, "response_format": "json"},
                    files={"file": (filename, audio, content_type)},
                )
    except EndpointRefused as exc:
        span.fail(exc).end()
        raise failed(ErrorKind.NOT_CONFIGURED, str(exc)) from None
    except httpx.TimeoutException as exc:
        span.fail(exc).end()
        raise failed(ErrorKind.TIMEOUT, f"no answer in {time_limit:.0f}s") from None
    except httpx.HTTPError as exc:
        span.fail(exc).end()
        raise failed(ErrorKind.NETWORK, type(exc).__name__) from None

    if response.status_code != 200:
        kind = classify_http_error(response.status_code, response.text)
        span.end(metadata={"status_code": response.status_code, "kind": str(kind)})
        raise failed(kind, _http_detail(response))
    try:
        text = str(response.json().get("text") or "").strip()
    except (ValueError, AttributeError):
        span.end(metadata={"kind": "bad-output"})
        raise failed(ErrorKind.BAD_OUTPUT, "unreadable response") from None
    latency_ms = int((_clock() - started) * 1000)
    span.end(output={"text": text} if tracing.include_text() else {"chars": len(text)})
    return Transcription(text, model, latency_ms, provider)


# --- model health (AI_PLAN.md §5) -------------------------------------------


@dataclass
class EntryHealth:
    chain: str
    label: str
    status: str  # ok | no-key | model-gone | auth | unknown
    detail: str = ""


async def _list_models(provider: str, time_limit: float = 10.0) -> tuple[set[str] | None, str]:
    """The model ids a provider offers to our key, or (None, why)."""
    spec = PROVIDERS[provider]
    if provider == "gemini":
        url = "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000"
        headers = {"x-goog-api-key": spec.api_key}
    else:
        url = f"{spec.base_url}/models"
        headers = {"Authorization": f"Bearer {spec.api_key}"}
    try:
        async with httpx.AsyncClient(timeout=time_limit, transport=_transport) as client:
            response = await client.get(url, headers=headers)
    except httpx.HTTPError as exc:
        return None, type(exc).__name__
    if response.status_code in (401, 403):
        return None, "auth"
    if response.status_code != 200:
        return None, f"HTTP {response.status_code}"
    try:
        data = response.json()
    except ValueError:
        return None, "unreadable list"
    if provider == "gemini":
        return {m.get("name", "").removeprefix("models/") for m in data.get("models", [])}, ""
    return {m.get("id", "") for m in data.get("data", [])}, ""


async def check_models() -> list[EntryHealth]:
    """Whether every model named in the chains still exists. Uses the providers'
    free model lists: no tokens are spent."""
    needed: dict[str, list[tuple[str, ChainEntry]]] = {}
    for name in CHAIN_NAMES:
        for entry in chain(name):
            needed.setdefault(entry.provider, []).append((name, entry))
    needed.setdefault("groq", []).append(
        ("transcribe", ChainEntry("groq", settings.ai_transcribe_model))
    )

    async def provider_rows(provider: str) -> list[EntryHealth]:
        rows = needed[provider]
        if not PROVIDERS[provider].api_key:
            return [EntryHealth(n, e.label, "no-key") for n, e in rows]
        models, why = await _list_models(provider)
        if models is None:
            status = "auth" if why == "auth" else "unknown"
            return [EntryHealth(n, e.label, status, why) for n, e in rows]
        out = []
        for name, entry in rows:
            if entry.model in models:
                out.append(EntryHealth(name, entry.label, "ok"))
            else:
                logger.error("AI config error: %s is not offered by %s", entry.label, provider)
                out.append(EntryHealth(name, entry.label, "model-gone", "not in the model list"))
        return out

    results = await asyncio.gather(*(provider_rows(p) for p in needed))
    return [row for rows in results for row in rows]

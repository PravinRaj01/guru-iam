"""The connection test for a user's own model (AI_PLAN.md §6a), ported from
Synapsed's `own_model_setup.run_checks`.

A few small calls, each reported in plain words. Answering, JSON and tool calls
are required: the coach needs tools and the small features need JSON.
Transcription is checked only when a transcription model is set. The whole test
stays inside TEST_SECONDS so that saving (which tests again) fits in Vercel's
60-second limit.
"""

import io
import time
import wave
from dataclasses import dataclass, replace

from pydantic import BaseModel

from app.services import llm_gateway
from app.services.ai import own_model
from app.services.ai.own_model import OwnModelError
from app.services.llm_gateway import AIError, OwnModel

TEST_SECONDS = 40.0
CALL_SECONDS = 15.0
MAX_TOKENS = 600  # room for a reasoning model to think before a one-word answer

WEATHER_TOOL = {
    "type": "function",
    "function": {
        "name": "get_weather",
        "description": "The weather in a city.",
        "parameters": {
            "type": "object",
            "properties": {"city": {"type": "string"}},
            "required": ["city"],
        },
    },
}


@dataclass
class Check:
    key: str
    label: str
    required: bool
    ok: bool = False
    detail: str = ""

    def as_dict(self) -> dict:
        return {
            "key": self.key,
            "label": self.label,
            "required": self.required,
            "ok": self.ok,
            "detail": self.detail,
        }


class _Ok(BaseModel):
    ok: bool


def _reason(exc: Exception) -> str:
    if isinstance(exc, llm_gateway.AllProvidersFailed) and exc.attempts:
        attempt = exc.attempts[0]
        return attempt.detail or str(attempt.kind)
    return str(exc) or type(exc).__name__


def _silence_wav() -> bytes:
    """One second of silence, 16 kHz mono."""
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(16000)
        out.writeframes(b"\x00\x00" * 16000)
    return buffer.getvalue()


async def run_checks(model: OwnModel) -> tuple[OwnModel, list[Check]]:
    """Tests the endpoint. Returns the model with what the test found (whether
    JSON mode works) and the checks. Touches no database."""
    address = Check("address", "The address can be reached", True)
    try:
        await own_model.check_endpoint(model.base_url)
    except OwnModelError as exc:
        address.detail = exc.message
        return model, [address]
    address.ok, address.detail = True, "A public https address."

    ends = time.monotonic() + TEST_SECONDS
    checks: list[Check] = [address]

    def time_left() -> float:
        return min(CALL_SECONDS, ends - time.monotonic())

    def out_of_time(check: Check) -> bool:
        if time_left() < 3:
            check.detail = "Not tried: the test ran out of time. Try again."
            checks.append(check)
            return True
        return False

    previous = llm_gateway.current_own_model()
    try:
        llm_gateway.use_own_model(model)
        chat = Check("chat", "Answers a question", True)
        if not out_of_time(chat):
            try:
                await llm_gateway.complete(
                    [{"role": "user", "content": "Reply with the single word OK."}],
                    [],
                    max_tokens=MAX_TOKENS,
                    time_limit=time_left(),
                )
                chat.ok, chat.detail = True, f"{model.chat_model} answered."
            except AIError as exc:
                chat.detail = _reason(exc)
            checks.append(chat)

        json_check = Check("json", "Answers in JSON", True)
        ask = [
            {
                "role": "user",
                "content": 'Reply with exactly this JSON object and nothing else: {"ok": true}',
            }
        ]
        # With response_format first; some servers refuse it, so then without.
        for json_mode in (True, False):
            if out_of_time(json_check):
                break
            llm_gateway.use_own_model(replace(model, json_mode=json_mode))
            try:
                reply = await llm_gateway.complete(
                    ask, [], schema=_Ok, max_tokens=MAX_TOKENS, time_limit=time_left()
                )
            except AIError as exc:
                json_check.detail = _reason(exc)
                continue
            if reply.parsed is not None and reply.parsed.ok is True:
                model = replace(model, json_mode=json_mode)
                json_check.ok = True
                json_check.detail = (
                    "JSON mode works."
                    if json_mode
                    else "Answers in JSON when asked (JSON mode isn't supported)."
                )
                checks.append(json_check)
                break
            json_check.detail = "The reply wasn't the JSON that was asked for."
        else:
            checks.append(json_check)
        llm_gateway.use_own_model(model)

        tools = Check("tools", "Calls tools", True)
        if not out_of_time(tools):
            try:
                reply = await llm_gateway.complete(
                    [{"role": "user", "content": "Use the get_weather tool for Kuala Lumpur."}],
                    [],
                    tools=[WEATHER_TOOL],
                    max_tokens=MAX_TOKENS,
                    time_limit=time_left(),
                )
                tools.ok = any(call.name == "get_weather" for call in reply.tool_calls)
                tools.detail = (
                    "Tool calls work."
                    if tools.ok
                    else "It answered in text instead of calling the tool. The coach needs "
                    "tool calls to look up your data."
                )
            except AIError as exc:
                tools.detail = _reason(exc)
            checks.append(tools)

        if model.transcribe_model:
            audio = Check("transcription", "Transcribes recordings", True)
            if not out_of_time(audio):
                try:
                    result = await llm_gateway.transcribe(
                        _silence_wav(), "silence.wav", "audio/wav", time_limit=time_left()
                    )
                    audio.ok = True
                    audio.detail = f"{result.model} answered."
                except AIError as exc:
                    audio.detail = _reason(exc)
                checks.append(audio)
    finally:
        llm_gateway.use_own_model(previous)
    return model, checks


def passed(checks: list[Check]) -> bool:
    """Every check that ran (transcription runs only when a model is set)."""
    return bool(checks) and all(c.ok for c in checks)

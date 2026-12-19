"""The LLM gateway against a fake transport: chains, fallback by error kind,
cooldowns, budgets, the deadline, JSON repair, tool calls, the own-model hook
and the model health check. No test reaches a real provider."""

import logging

import httpx
import pytest
from pydantic import BaseModel, Field

from app.core.config import settings
from app.services import llm_gateway as gw
from app.services import tracing
from app.services.llm_gateway import ErrorKind
from tests.ai_fakes import FakeAI, chat, error

GROQ_BIG = "groq:openai/gpt-oss-120b"
GROQ_SMALL = "groq:openai/gpt-oss-20b"
GEMINI = "gemini:gemini-3.5-flash-lite"
SEALION = "sealion:aisingapore/Qwen-SEA-LION-v4.5-27B-IT"

USER = [{"role": "user", "content": "hello"}]


def entries(*labels: str) -> list[gw.ChainEntry]:
    return gw.parse_chain(",".join(labels))


# --- chains -------------------------------------------------------------------


def test_parse_chain_skips_malformed_entries(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.ERROR):
        parsed = gw.parse_chain(" groq:a/b , nope:x, gemini:, sealion:m ,, ")
    assert [e.label for e in parsed] == ["groq:a/b", "sealion:m"]
    assert "AI config error" in caplog.text


def test_named_chains_come_from_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ai_chain_content", "gemini:x,groq:y")
    assert [e.label for e in gw.chain("content")] == ["gemini:x", "groq:y"]
    with pytest.raises(ValueError):
        gw.chain("nope")


async def test_no_keyed_provider_is_not_configured() -> None:
    # conftest blanks every key
    with pytest.raises(gw.AINotConfigured):
        await gw.complete(USER, entries(GROQ_SMALL, GEMINI))


async def test_first_entry_answers(fake_ai: FakeAI) -> None:
    fake_ai.reply(GROQ_SMALL, chat("hi there", prompt_tokens=12, completion_tokens=3))
    result = await gw.complete(USER, entries(GROQ_SMALL, GEMINI))
    assert (result.text, result.label, result.total_tokens) == ("hi there", GROQ_SMALL, 15)
    assert result.failed_before == []
    assert fake_ai.labels() == [GROQ_SMALL]


async def test_unkeyed_entries_are_skipped(fake_ai: FakeAI, monkeypatch) -> None:
    monkeypatch.setattr(settings, "groq_api_key", "")
    fake_ai.reply(GEMINI, chat("from gemini"))
    result = await gw.complete(USER, entries(GROQ_SMALL, GEMINI))
    assert result.label == GEMINI
    assert [a.kind for a in result.failed_before] == [ErrorKind.NOT_CONFIGURED]


# --- what is sent ---------------------------------------------------------------


async def test_messages_are_scrubbed_before_sending(fake_ai: FakeAI) -> None:
    fake_ai.reply(GROQ_SMALL, chat())
    await gw.complete(
        [{"role": "user", "content": "mail me at sam@example.com or +60 12-345 6789"}],
        entries(GROQ_SMALL),
    )
    sent = fake_ai.calls[0][1]["messages"][0]["content"]
    assert "sam@example.com" not in sent and "345" not in sent
    assert "[email]" in sent and "[phone]" in sent


async def test_provider_specific_body(fake_ai: FakeAI) -> None:
    for label in (GROQ_SMALL, GEMINI, SEALION):
        fake_ai.reply(label, chat('{"a": 1}'))

    class Shape(BaseModel):
        a: int

    for label in (GROQ_SMALL, GEMINI, SEALION):
        await gw.complete(USER, entries(label), schema=Shape)
    groq, gemini, sealion = (body for _, body in fake_ai.calls)
    assert groq["reasoning_effort"] == "low"
    assert groq["response_format"] == {"type": "json_object"}
    assert "reasoning_effort" not in gemini and gemini["response_format"]
    # SEA-LION doesn't honour JSON mode and must be told not to think
    assert "response_format" not in sealion
    assert sealion["chat_template_kwargs"] == {"enable_thinking": False}


# --- fallback by error kind -------------------------------------------------------


@pytest.mark.parametrize(
    ("status", "body", "kind"),
    [
        (429, {"error": {"message": "Rate limit reached on tokens per minute"}}, "rate-limit"),
        (
            429,
            {"error": {"message": "Limit 1000, Used 1000 requests per day (RPD)"}},
            "quota-exhausted",
        ),
        (
            429,
            [
                {
                    "error": {
                        "status": "RESOURCE_EXHAUSTED",
                        "message": "Quota exceeded for metric: "
                        "generate_content_free_tier_requests, limit: 0 PerDay",
                    }
                }
            ],
            "quota-exhausted",
        ),
        (
            404,
            {"error": {"message": "The model does not exist", "code": "model_not_found"}},
            "model-gone",
        ),
        (
            404,
            [{"error": {"code": 404, "message": "models/x is not found for API version v1beta"}}],
            "model-gone",
        ),
        (403, {"error": {"message": "no access", "type": "key_model_access_denied"}}, "model-gone"),
        (401, {"error": {"message": "Invalid API Key"}}, "auth"),
        (413, {"error": {"message": "Request too large for model"}}, "too-large"),
        (400, {"error": {"message": "context_length_exceeded"}}, "too-large"),
        (400, {"error": {"message": "blocked by safety settings"}}, "blocked"),
        (503, {"error": {"message": "over capacity"}}, "overloaded"),
        (500, {"error": {"message": "boom"}}, "server"),
        (400, {"error": {"message": "tool_choice is invalid"}}, "bad-request"),
    ],
)
def test_classify_http_error(status: int, body, kind: str) -> None:
    import json

    assert gw.classify_http_error(status, json.dumps(body)) == kind


# Gemini's OpenAI-compatible endpoint, as it answered on 2026-12-17 after 15
# requests in a minute (the Help links left out). It sends no Retry-After header.
GEMINI_MINUTE_429 = """[{
  "error": {
    "code": 429,
    "message": "You exceeded your current quota, please check your plan and billing details. \
\\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_\
requests, limit: 15, model: gemini-3.5-flash-lite, description: Generate content requests per \
minute limit exceeded on Free Tier.\\nPlease retry in 43.632500656s.",
    "status": "RESOURCE_EXHAUSTED",
    "details": [
      {
        "@type": "type.googleapis.com/google.rpc.QuotaFailure",
        "violations": [
          {
            "description": "Generate content requests per minute limit exceeded on Free Tier.",
            "quotaMetric": "generativelanguage.googleapis.com/generate_content_free_tier_requests",
            "quotaId": "GenerateRequestsPerMinutePerProjectPerModel-FreeTier",
            "quotaDimensions": {"model": "gemini-3.5-flash-lite", "location": "global"},
            "quotaValue": "15"
          }
        ]
      },
      {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "43s"}
    ]
  }
}]"""
GEMINI_DAY_429 = GEMINI_MINUTE_429.replace("per minute", "per day").replace("PerMinute", "PerDay")
GROQ_MINUTE_429 = (
    '{"error": {"message": "Rate limit reached for model `openai/gpt-oss-120b` on tokens per '
    'minute (TPM): Limit 8000, Used 7000, Requested 1500. Please try again in 3.75s.", '
    '"type": "tokens", "code": "rate_limit_exceeded"}}'
)
GROQ_DAY_429 = (
    '{"error": {"message": "Rate limit reached for model `openai/gpt-oss-120b` on requests per '
    'day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24.3s.", '
    '"type": "requests", "code": "rate_limit_exceeded"}}'
)


@pytest.mark.parametrize(
    ("body", "kind"),
    [
        (GEMINI_MINUTE_429, "rate-limit"),
        (GEMINI_DAY_429, "quota-exhausted"),
        (GROQ_MINUTE_429, "rate-limit"),
        (GROQ_DAY_429, "quota-exhausted"),
        # No limit named: the wait decides
        (
            '{"error": {"message": "Too many requests. Please try again in 20m0s."}}',
            "quota-exhausted",
        ),
        ('{"error": {"message": "Too many requests. Please retry in 5s."}}', "rate-limit"),
        ('{"error": {"message": "Quota exceeded for metric: requests"}}', "rate-limit"),
    ],
)
def test_a_429_is_a_daily_quota_only_when_it_says_so(body: str, kind: str) -> None:
    assert gw.classify_http_error(429, body) == kind


@pytest.mark.parametrize(
    ("text", "seconds"),
    [
        (GEMINI_MINUTE_429, 43.632500656),
        ('"retryDelay": "43s"', 43.0),
        (GROQ_DAY_429, 864.3),
        ("Please try again in 120ms", 0.12),
        ("Please try again in 1h2m", 3720.0),
        ("Please try again later", None),
        ("", None),
    ],
)
def test_retry_delay_reads_the_wait_in_the_body(text: str, seconds: float | None) -> None:
    assert gw.retry_delay(text) == (pytest.approx(seconds) if seconds is not None else None)


async def test_geminis_minute_limit_waits_its_delay_not_an_hour(fake_ai: FakeAI) -> None:
    """#41: a burst over Gemini's requests per minute turned it off for an hour."""
    fake_ai.reply(GEMINI, httpx.Response(429, text=GEMINI_MINUTE_429))
    fake_ai.reply(SEALION, chat("sea-lion answers"))
    chain = entries(GEMINI, SEALION)

    first = await gw.complete(USER, chain)
    assert first.failed_before[0].kind == ErrorKind.RATE_LIMIT

    fake_ai.clock.now += 40  # still inside the 43.6 s it asked for
    assert (await gw.complete(USER, chain)).failed_before[0].kind == ErrorKind.COOLING_DOWN

    fake_ai.clock.now += 5
    fake_ai.reply(GEMINI, chat("gemini is back"))
    assert (await gw.complete(USER, chain)).label == GEMINI


async def test_a_quota_429_waits_the_delay_groq_gives(fake_ai: FakeAI) -> None:
    fake_ai.reply(GROQ_BIG, httpx.Response(429, text=GROQ_DAY_429))
    fake_ai.reply(GEMINI, chat("gemini answers"))
    chain = entries(GROQ_BIG, GEMINI)

    first = await gw.complete(USER, chain)
    assert first.failed_before[0].kind == ErrorKind.QUOTA_EXHAUSTED

    fake_ai.clock.now += 860  # still cooling: Groq isn't called
    await gw.complete(USER, chain)
    assert fake_ai.labels().count(GROQ_BIG) == 1

    fake_ai.clock.now += 5  # 14m24.3s have passed: one request has freed up
    fake_ai.reply(GROQ_BIG, chat("groq is back"))
    assert (await gw.complete(USER, chain)).label == GROQ_BIG


async def test_a_short_wait_on_a_daily_quota_still_cools_an_hour(fake_ai: FakeAI) -> None:
    short = GEMINI_DAY_429.replace("43.632500656s", "5s").replace('"43s"', '"5s"')
    fake_ai.reply(GEMINI, httpx.Response(429, text=short))
    fake_ai.reply(SEALION, chat("sea-lion answers"))
    chain = entries(GEMINI, SEALION)

    await gw.complete(USER, chain)
    fake_ai.clock.now += 120  # past the 5 s it gave, but a day's quota cools an hour
    await gw.complete(USER, chain)
    assert fake_ai.labels().count(GEMINI) == 1


async def test_rate_limit_falls_through_and_cools_down(fake_ai: FakeAI) -> None:
    fake_ai.reply(
        GROQ_SMALL, error(429, {"error": {"code": "rate_limit_exceeded"}}, **{"retry-after": "12"})
    )
    fake_ai.reply(GEMINI, chat("gemini answers"))
    chain = entries(GROQ_SMALL, GEMINI)

    first = await gw.complete(USER, chain)
    assert first.label == GEMINI
    assert [(a.kind, a.detail) for a in first.failed_before] == [
        (ErrorKind.RATE_LIMIT, "HTTP 429 rate_limit_exceeded")
    ]

    # Within its retry-after, Groq isn't called at all
    second = await gw.complete(USER, chain)
    assert second.failed_before[0].kind == ErrorKind.COOLING_DOWN
    assert fake_ai.labels() == [GROQ_SMALL, GEMINI, GEMINI]

    # After it, Groq is tried again
    fake_ai.clock.now += 13
    fake_ai.reply(GROQ_SMALL, chat("groq is back"))
    assert (await gw.complete(USER, chain)).label == GROQ_SMALL


async def test_all_quota_exhausted_says_so(fake_ai: FakeAI) -> None:
    daily = error(429, {"error": {"message": "tokens per day (TPD): Limit 500000"}})
    fake_ai.reply(GROQ_SMALL, daily).reply(GEMINI, daily)
    with pytest.raises(gw.AllProvidersFailed) as caught:
        await gw.complete(USER, entries(GROQ_SMALL, GEMINI))
    assert caught.value.quota_exhausted
    assert "free AI quota" in caught.value.user_message
    assert "Settings → AI model" in caught.value.user_message

    # An hour's cooldown, not 30 s
    fake_ai.clock.now += 120
    with pytest.raises(gw.AllProvidersFailed) as again:
        await gw.complete(USER, entries(GROQ_SMALL, GEMINI))
    assert len(fake_ai.calls) == 2
    assert again.value.quota_exhausted


async def test_mixed_failures_are_not_called_quota(fake_ai: FakeAI) -> None:
    fake_ai.reply(GROQ_SMALL, error(429, {"error": {"message": "requests per day"}}))
    fake_ai.reply(GEMINI, error(503))
    with pytest.raises(gw.AllProvidersFailed) as caught:
        await gw.complete(USER, entries(GROQ_SMALL, GEMINI))
    assert not caught.value.quota_exhausted
    assert "busy" in caught.value.user_message


async def test_retired_model_is_logged_as_config_error(
    fake_ai: FakeAI, caplog: pytest.LogCaptureFixture
) -> None:
    fake_ai.reply(SEALION, error(403, {"error": {"type": "key_model_access_denied"}}))
    fake_ai.reply(GEMINI, chat())
    with caplog.at_level(logging.ERROR):
        result = await gw.complete(USER, entries(SEALION, GEMINI))
    assert result.failed_before[0].kind == ErrorKind.MODEL_GONE
    assert f"AI config error: {SEALION}: model-gone" in caplog.text


async def test_rejected_key_skips_that_providers_other_models(fake_ai: FakeAI) -> None:
    fake_ai.reply(GROQ_BIG, error(401, {"error": {"message": "Invalid API Key"}}))
    fake_ai.reply(GEMINI, chat())
    result = await gw.complete(USER, entries(GROQ_BIG, GROQ_SMALL, GEMINI))
    assert result.label == GEMINI
    assert [a.kind for a in result.failed_before] == [ErrorKind.AUTH, ErrorKind.AUTH]
    assert fake_ai.labels() == [GROQ_BIG, GEMINI]


async def test_bad_request_stops_the_chain(fake_ai: FakeAI) -> None:
    fake_ai.reply(GROQ_SMALL, error(400, {"error": {"message": "'messages' is required"}}))
    fake_ai.reply(GEMINI, chat())
    with pytest.raises(gw.AllProvidersFailed):
        await gw.complete(USER, entries(GROQ_SMALL, GEMINI))
    assert fake_ai.labels() == [GROQ_SMALL]


@pytest.mark.parametrize(
    ("reply", "kind"),
    [
        (httpx.ReadTimeout("slow"), ErrorKind.TIMEOUT),
        (httpx.ConnectError("down"), ErrorKind.NETWORK),
        (chat(""), ErrorKind.BAD_OUTPUT),
        (chat("half an ans", finish="length"), ErrorKind.BAD_OUTPUT),
        (chat("nope", finish="content_filter"), ErrorKind.BLOCKED),
        (httpx.Response(200, text="<html>"), ErrorKind.BAD_OUTPUT),
    ],
)
async def test_unusable_answers_fall_through(fake_ai: FakeAI, reply, kind: ErrorKind) -> None:
    fake_ai.reply(GROQ_SMALL, reply).reply(GEMINI, chat("fine"))
    result = await gw.complete(USER, entries(GROQ_SMALL, GEMINI))
    assert result.text == "fine"
    assert result.failed_before[0].kind == kind


async def test_error_detail_never_holds_the_body(fake_ai: FakeAI) -> None:
    echoed = {"error": {"message": "your prompt 'I relapsed last night' was too long"}}
    fake_ai.reply(GROQ_SMALL, error(500, echoed)).reply(GEMINI, error(500, echoed))
    with pytest.raises(gw.AllProvidersFailed) as caught:
        await gw.complete(USER, entries(GROQ_SMALL, GEMINI))
    assert "relapsed" not in str(caught.value)


# --- deadline and budget ------------------------------------------------------------


async def test_no_provider_starts_without_time_left(fake_ai: FakeAI) -> None:
    fake_ai.reply(GROQ_SMALL, chat())
    deadline = gw.Deadline(10)
    fake_ai.clock.now += 6
    with pytest.raises(gw.AllProvidersFailed) as caught:
        await gw.complete(USER, entries(GROQ_SMALL), deadline=deadline)
    assert caught.value.attempts[0].kind == ErrorKind.NO_TIME
    assert fake_ai.calls == []


async def test_call_timeout_is_capped_by_the_deadline(fake_ai: FakeAI, monkeypatch) -> None:
    seen: list[float] = []
    real = gw._call

    async def spy(entry, messages, *, time_limit, **kwargs):
        seen.append(time_limit)
        return await real(entry, messages, time_limit=time_limit, **kwargs)

    monkeypatch.setattr(gw, "_call", spy)
    fake_ai.reply(GROQ_SMALL, chat())
    deadline = gw.Deadline(30)
    fake_ai.clock.now += 22
    await gw.complete(USER, entries(GROQ_SMALL), time_limit=20, deadline=deadline)
    assert seen == [8]


async def test_a_model_that_timed_out_is_skipped_for_the_rest_of_the_request(
    fake_ai: FakeAI,
) -> None:
    # u13 on 2026-12-18: SEA-LION timed out on the tool step, then took 16 s
    # more for the reply (#63).
    def hang() -> Exception:
        fake_ai.clock.now += 20
        return httpx.ReadTimeout("slow")

    fake_ai.reply(SEALION, hang).reply(GROQ_BIG, chat("big"))
    chain = entries(SEALION, GROQ_BIG)
    deadline = gw.Deadline(50)
    first = await gw.complete(USER, chain, deadline=deadline)
    assert first.label == GROQ_BIG
    assert first.failed_before[0].kind == ErrorKind.TIMEOUT

    second = await gw.complete(USER, chain, deadline=deadline)
    assert second.label == GROQ_BIG
    assert second.failed_before[0].kind == ErrorKind.SLOW
    assert fake_ai.labels() == [SEALION, GROQ_BIG, GROQ_BIG]  # no second wait
    assert deadline.remaining() == pytest.approx(30)

    # The next request tries it again.
    fake_ai.reply(SEALION, chat("sealion"))
    assert (await gw.complete(USER, chain)).label == SEALION


async def test_a_provider_window_cuts_its_calls_short_then_skips_it(
    fake_ai: FakeAI, monkeypatch
) -> None:
    # #79: SEA-LION gets the first 12 s of a regional support turn.
    seen: list[tuple[str, float]] = []
    real = gw._call

    async def spy(entry, messages, *, time_limit, **kwargs):
        seen.append((entry.label, time_limit))
        return await real(entry, messages, time_limit=time_limit, **kwargs)

    def slow_answer():
        fake_ai.clock.now += 8
        return chat("sealion")

    monkeypatch.setattr(gw, "_call", spy)
    fake_ai.reply(SEALION, slow_answer).reply(GROQ_BIG, chat("big"))
    chain = entries(SEALION, GROQ_BIG)
    deadline = gw.Deadline(50)
    deadline.limit_provider("sealion", 12)

    first = await gw.complete(USER, chain, deadline=deadline)
    assert first.label == SEALION
    second = await gw.complete(USER, chain, deadline=deadline)  # 4 s left: not enough
    assert second.label == GROQ_BIG
    assert second.failed_before[0].kind == ErrorKind.SLOW
    assert seen == [(SEALION, 12), (GROQ_BIG, 20)]  # cut at the window; 120b gets its usual


async def test_a_provider_window_leaves_other_providers_and_requests_alone(
    fake_ai: FakeAI, monkeypatch
) -> None:
    seen: list[float] = []
    real = gw._call

    async def spy(entry, messages, *, time_limit, **kwargs):
        seen.append(time_limit)
        return await real(entry, messages, time_limit=time_limit, **kwargs)

    monkeypatch.setattr(gw, "_call", spy)
    fake_ai.reply(SEALION, chat("sealion")).reply(GROQ_BIG, chat("big"))
    limited = gw.Deadline(50)
    limited.limit_provider("sealion", 12)
    assert (await gw.complete(USER, entries(GROQ_BIG), deadline=limited)).label == GROQ_BIG
    assert (await gw.complete(USER, entries(SEALION), deadline=gw.Deadline(50))).label == SEALION
    assert seen == [20, 20]


async def test_sealion_requests_per_minute_budget(fake_ai: FakeAI) -> None:
    fake_ai.reply(SEALION, chat("sealion")).reply(GEMINI, chat("gemini"))
    chain = entries(SEALION, GEMINI)
    answers = [(await gw.complete(USER, chain)).label for _ in range(10)]
    # Nine a minute; the tenth would wait far longer than 2 s, so it moves on
    assert answers == [SEALION] * 9 + [GEMINI]

    fake_ai.clock.now += 61
    assert (await gw.complete(USER, chain)).label == SEALION


async def test_groq_budget_is_counted_per_model(fake_ai: FakeAI) -> None:
    # Groq's free tokens-per-minute are per model: a spent 120b leaves 20b free.
    fake_ai.reply(GROQ_BIG, chat("big", prompt_tokens=6500, completion_tokens=100))
    fake_ai.reply(GROQ_SMALL, chat("small")).reply(GEMINI, chat("gemini"))
    chain = entries(GROQ_BIG, GROQ_SMALL, GEMINI)
    assert (await gw.complete(USER, chain)).label == GROQ_BIG
    second = await gw.complete(USER, chain)
    assert second.label == GROQ_SMALL
    assert second.failed_before[0].kind == ErrorKind.BUDGET


async def test_groq_requests_per_minute_budget(fake_ai: FakeAI) -> None:
    # gpt-oss-20b allows 10 requests a minute (#64): the 11th moves on at once
    # instead of waiting for Groq's 429.
    fake_ai.reply(GROQ_SMALL, chat("small")).reply(GEMINI, chat("gemini"))
    chain = entries(GROQ_SMALL, GEMINI)
    answers = [(await gw.complete(USER, chain)) for _ in range(11)]
    assert [a.label for a in answers] == [GROQ_SMALL] * 10 + [GEMINI]
    assert answers[-1].failed_before[0].kind == ErrorKind.BUDGET
    assert len(fake_ai.calls) == 11  # no request was sent to Groq for the 11th

    fake_ai.clock.now += 61
    assert (await gw.complete(USER, chain)).label == GROQ_SMALL


async def test_safeguard_has_its_own_lower_limit(fake_ai: FakeAI) -> None:
    safeguard = "groq:openai/gpt-oss-safeguard-20b"
    assert gw.PROVIDERS["groq"].limits("openai/gpt-oss-safeguard-20b") == (3, 1750)
    assert gw.PROVIDERS["groq"].limits("openai/gpt-oss-120b") == (10, 7000)
    hash(gw.PROVIDERS["groq"])  # a frozen spec stays hashable
    fake_ai.reply(safeguard, chat("safe")).reply(GEMINI, chat("gemini"))
    chain = entries(safeguard, GEMINI)
    answers = [(await gw.complete(USER, chain)).label for _ in range(4)]
    assert answers == [safeguard] * 3 + [GEMINI]


async def test_tool_definitions_count_towards_the_estimate() -> None:
    tools = [{"type": "function", "function": {"name": "x" * 3000}}]
    assert gw._estimate_tokens(USER, 0, tools) > gw._estimate_tokens(USER, 0) + 900


async def test_groq_tool_use_failed_moves_down_the_chain(fake_ai: FakeAI) -> None:
    # gpt-oss sometimes calls a tool when none is offered; Groq answers 400.
    body = {"error": {"code": "tool_use_failed", "message": "Failed to call a function."}}
    fake_ai.reply(GROQ_SMALL, error(400, body)).reply(GEMINI, chat("gemini"))
    result = await gw.complete(USER, entries(GROQ_SMALL, GEMINI))
    assert result.label == GEMINI
    assert result.failed_before[0].kind == ErrorKind.BAD_OUTPUT


async def test_short_budget_wait_is_taken(fake_ai: FakeAI) -> None:
    fake_ai.reply(SEALION, chat())
    chain = entries(SEALION)
    for _ in range(9):
        await gw.complete(USER, chain)
    fake_ai.clock.now += 59  # the oldest request leaves the window in 1 s
    before = fake_ai.clock.now
    result = await gw.complete(USER, chain)
    assert result.label == SEALION
    assert fake_ai.clock.now == pytest.approx(before + 1)


# --- JSON replies ----------------------------------------------------------------


class Sentiment(BaseModel):
    label: str = Field(pattern="^(positive|neutral|negative)$")
    score: float = Field(ge=-1, le=1)


async def test_json_reply_in_code_fences_is_accepted(fake_ai: FakeAI) -> None:
    fake_ai.reply(SEALION, chat('```json\n{"label": "positive", "score": 0.6}\n```'))
    result = await gw.complete(USER, entries(SEALION), schema=Sentiment)
    assert result.parsed == Sentiment(label="positive", score=0.6)
    assert not result.repaired


async def test_invalid_json_gets_one_repair(fake_ai: FakeAI) -> None:
    fake_ai.reply(
        GROQ_SMALL,
        chat('{"label": "happy", "score": 0.6}', prompt_tokens=10, completion_tokens=5),
        chat('{"label": "positive", "score": 0.6}', prompt_tokens=20, completion_tokens=6),
    )
    result = await gw.complete(USER, entries(GROQ_SMALL, GEMINI), schema=Sentiment)
    assert result.parsed.label == "positive"
    assert result.repaired
    assert (result.prompt_tokens, result.completion_tokens) == (30, 11)
    repair = fake_ai.calls[1][1]["messages"]
    assert repair[-2] == {"role": "assistant", "content": '{"label": "happy", "score": 0.6}'}
    assert "label" in repair[-1]["content"] and "pattern" in repair[-1]["content"]


async def test_json_still_invalid_after_repair_moves_on(fake_ai: FakeAI) -> None:
    fake_ai.reply(GROQ_SMALL, chat("I think it's positive!"))
    fake_ai.reply(GEMINI, chat('{"label": "neutral", "score": 0}'))
    result = await gw.complete(USER, entries(GROQ_SMALL, GEMINI), schema=Sentiment)
    assert result.label == GEMINI
    assert result.failed_before[0].kind == ErrorKind.BAD_OUTPUT
    assert "after a repair" in result.failed_before[0].detail
    assert fake_ai.labels() == [GROQ_SMALL, GROQ_SMALL, GEMINI]


def test_parse_json_reply_finds_the_object_in_chatter() -> None:
    assert gw.parse_json_reply('Sure! {"a": 1} Hope that helps') == {"a": 1}
    with pytest.raises(ValueError):
        gw.parse_json_reply("no json here")


# --- tool calls ------------------------------------------------------------------

TOOLS = [{"type": "function", "function": {"name": "get_streak", "parameters": {"type": "object"}}}]


async def test_tool_calls_are_parsed(fake_ai: FakeAI) -> None:
    call = {
        "id": "c1",
        "type": "function",
        "function": {"name": "get_streak", "arguments": '{"days": 7}'},
        "extra_content": {"google": {"thought_signature": "sig"}},
    }
    bad = {"id": "c2", "type": "function", "function": {"name": "get_streak", "arguments": "{oops"}}
    fake_ai.reply(GEMINI, chat("", tool_calls=[call, bad], finish="tool_calls"))
    result = await gw.complete(USER, entries(GEMINI), tools=TOOLS)
    first, second = result.tool_calls
    assert (first.name, first.arguments, first.extra) == (
        "get_streak",
        {"days": 7},
        {"google": {"thought_signature": "sig"}},
    )
    assert second.arguments == {} and second.raw_arguments == "{oops"
    assert fake_ai.calls[0][1]["tool_choice"] == "auto"


async def test_history_tool_calls_fit_each_provider(fake_ai: FakeAI) -> None:
    history = [
        *USER,
        {
            "role": "assistant",
            "content": None,
            "tool_calls": [
                {
                    "id": "c1",
                    "type": "function",
                    "function": {"name": "get_streak", "arguments": "{}"},
                }
            ],
        },
        {"role": "tool", "tool_call_id": "c1", "content": "7"},
    ]
    fake_ai.reply(GROQ_SMALL, error(503)).reply(GEMINI, chat("you're on day 7"))
    await gw.complete(history, entries(GROQ_SMALL, GEMINI), tools=TOOLS)
    groq_call = fake_ai.calls[0][1]["messages"][1]["tool_calls"][0]
    gemini_call = fake_ai.calls[1][1]["messages"][1]["tool_calls"][0]
    assert "extra_content" not in groq_call
    # Gemini refuses a call made elsewhere unless it carries a signature
    assert gemini_call["extra_content"] == gw.FOREIGN_SIGNATURE
    # tool-call arguments are left as they are by the scrubber
    assert gemini_call["function"] == {"name": "get_streak", "arguments": "{}"}


# --- the user's own model ----------------------------------------------------------

OWN = gw.OwnModel("https://models.example.org/v1", "own-key", "my-llama")


async def test_own_model_is_the_whole_chain(fake_ai: FakeAI) -> None:
    sent: list[dict] = []

    async def sender(model, body, time_limit):
        sent.append(body)
        return httpx.Response(200, json=chat("from my model"))

    gw.register_own_model_sender(sender)
    gw.use_own_model(OWN)
    result = await gw.complete(USER, entries(GROQ_SMALL, GEMINI))
    assert (result.text, result.label) == ("from my model", "own:my-llama")
    assert sent[0]["model"] == "my-llama"
    assert fake_ai.calls == []


async def test_own_model_failure_never_reaches_shared_providers(fake_ai: FakeAI) -> None:
    async def sender(model, body, time_limit):
        raise httpx.ConnectError("refused")

    gw.register_own_model_sender(sender)
    gw.use_own_model(OWN)
    fake_ai.reply(GROQ_SMALL, chat())
    with pytest.raises(gw.OwnModelFailed) as caught:
        await gw.complete(USER, entries(GROQ_SMALL))
    assert fake_ai.calls == []
    assert "Settings" in caught.value.user_message
    assert "models.example.org" not in str(caught.value)


async def test_shared_chain_when_own_model_not_allowed(fake_ai: FakeAI) -> None:
    gw.use_own_model(OWN)
    fake_ai.reply(GROQ_SMALL, chat("shared"))
    result = await gw.complete(USER, entries(GROQ_SMALL), allow_own_model=False)
    assert result.label == GROQ_SMALL


async def test_own_model_without_a_sender_is_not_configured(fake_ai: FakeAI) -> None:
    gw.use_own_model(OWN)
    with pytest.raises(gw.AINotConfigured):
        await gw.complete(USER, entries(GROQ_SMALL))


# --- tracing ---------------------------------------------------------------------


async def test_spans_hold_no_text_unless_allowed(fake_ai: FakeAI, monkeypatch) -> None:
    monkeypatch.setattr(settings, "opik_enabled", True)
    monkeypatch.setattr(settings, "opik_api_key", "fake")
    fake_ai.reply(GROQ_SMALL, error(429)).reply(GEMINI, chat("a private reply"))
    trace = tracing.start_trace("test")
    try:
        await gw.complete(
            [{"role": "user", "content": "a private message"}], entries(GROQ_SMALL, GEMINI)
        )
        assert [s.provider for s in trace.spans] == ["groq", "gemini"]
        dumped = repr([(s.input, s.output) for s in trace.spans])
        assert "private" not in dumped
        assert trace.spans[1].output == {"chars": len("a private reply")}
        assert "fallback" in trace.tags

        monkeypatch.setattr(settings, "opik_include_text", True)
        await gw.complete([{"role": "user", "content": "now visible"}], entries(GEMINI))
        assert "now visible" in repr(trace.spans[-1].input)
    finally:
        trace.discard()


# --- model health --------------------------------------------------------------------


async def test_check_models(fake_ai: FakeAI, monkeypatch) -> None:
    monkeypatch.setattr(settings, "sealion_api_key", "")
    fake_ai.models["groq"] = ["openai/gpt-oss-20b", "whisper-large-v3-turbo"]
    fake_ai.models["gemini"] = ["gemini-3.5-flash-lite"]
    rows = {(r.chain, r.label): r.status for r in await gw.check_models()}
    assert rows[("router", GROQ_SMALL)] == "ok"
    assert rows[("tools_en", GROQ_BIG)] == "model-gone"
    assert rows[("content", GEMINI)] == "ok"
    assert rows[("chat_regional", SEALION)] == "no-key"
    assert rows[("transcribe", "groq:whisper-large-v3-turbo")] == "ok"


async def test_check_models_reports_a_rejected_key(fake_ai: FakeAI) -> None:
    fake_ai.models["groq"] = error(401)
    rows = await gw.check_models()
    assert {r.status for r in rows if r.label.startswith("groq:")} == {"auth"}

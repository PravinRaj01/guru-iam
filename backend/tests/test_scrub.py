"""Emails and phone numbers are replaced before any text reaches a provider;
numbers that are data (steps, dates, ids, decimals) are left alone."""

import pytest

from app.services.ai.scrub import EMAIL_PLACEHOLDER, PHONE_PLACEHOLDER, scrub_messages, scrub_text


@pytest.mark.parametrize(
    "text",
    [
        "call me 012-345 6789",
        "my number is +60 12-345 6789",
        "US: (415) 555-0132",
        "Befrienders 03-7627 2929",
        "0123456789",
        "+6591234567",
    ],
)
def test_phone_numbers_are_replaced(text: str) -> None:
    scrubbed = scrub_text(text)
    assert PHONE_PLACEHOLDER in scrubbed
    assert not any(ch.isdigit() for ch in scrubbed.replace("US:", ""))


@pytest.mark.parametrize(
    "text",
    [
        "walked 12000 steps today",
        "sober since 2026-03-14",
        "since 14/03/2026",
        "order id 123456789012",
        "hrv 42.5 and resting hr 61",
        "app version 1.2.3.4",
        "day 365!",
    ],
)
def test_data_numbers_are_kept(text: str) -> None:
    assert scrub_text(text) == text


def test_emails_are_replaced() -> None:
    assert scrub_text("write to Sam.Lee+aa@mail.example.co") == f"write to {EMAIL_PLACEHOLDER}"


def test_messages_scrub_text_but_not_tool_arguments() -> None:
    messages = [
        {"role": "user", "content": "I'm at sam@example.com"},
        {"role": "user", "content": [{"type": "text", "text": "ring 012-345 6789"}]},
        {
            "role": "assistant",
            "content": None,
            "tool_calls": [{"function": {"name": "x", "arguments": '{"to": "sam@example.com"}'}}],
        },
    ]
    scrubbed = scrub_messages(messages)
    assert scrubbed[0]["content"] == f"I'm at {EMAIL_PLACEHOLDER}"
    assert scrubbed[1]["content"][0]["text"] == f"ring {PHONE_PLACEHOLDER}"
    assert scrubbed[2] == messages[2]
    # The originals are untouched
    assert messages[0]["content"] == "I'm at sam@example.com"

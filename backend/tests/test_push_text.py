"""Push text in the member's language (#197). English keeps its old wording;
Malay and Tamil use the bell's words."""

import pytest

from app.services import push, push_text
from app.services.ai import proactive
from app.services.ai.scheduled_check import _title
from app.services.scheduled_notifications import daily_message, milestone_message, weekly_message


def test_unknown_or_missing_languages_fall_back_to_english() -> None:
    for value in (None, "", "fr", 3):
        assert push_text.language(value) == "en"
    assert daily_message(0, push_text.language("fr"))["title"] == "🌅 Daily Check-in Reminder"


def test_english_keeps_its_wording() -> None:
    assert daily_message(3)["body"] == "You're on day 4! Keep building momentum with a check-in."
    assert milestone_message(7)["title"] == "🎉 7 Days Sober!"


def test_the_daily_reminder_in_malay_and_tamil() -> None:
    ms = daily_message(4, "ms")
    assert (ms["title"], ms["body"]) == (
        "Masa untuk daftar masuk",
        "Hari 5: teruskan streak anda dengan daftar masuk.",
    )
    assert ms["url"] == "/check-in"
    assert ms["data"] == {"type": "daily_reminder", "streak": 4}
    assert daily_message(0, "ta")["body"] == "ஒரு சிறு செக் இன் உங்கள் மீட்பு நாளைத் தொடங்கும்."


def test_the_weekly_report_in_malay_keeps_the_bell_numbers() -> None:
    message = weekly_message(12, ["Great", "Good", "Great"], 2, 1, "ms")
    assert message["title"] == "Laporan mingguan anda"
    assert message["body"] == (
        "Daftar masuk: 3 · Catatan jurnal: 2 · Streak: 12. Mood anda sangat baik minggu ini."
    )
    assert message["data"]["mood"] == "great"
    assert message["data"]["check_ins"] == 3


def test_a_milestone_in_tamil() -> None:
    assert milestone_message(1, "ta")["title"] == "நிதானமான உங்கள் முதல் நாள்!"
    message = milestone_message(30, "ta")
    assert message["title"] == "30 நாட்கள் நிதானம்!"
    assert message["url"] == "/achievements"


@pytest.mark.parametrize(
    ("lang", "title"),
    [("en", "Reminder"), ("ms", "Peringatan"), ("ta", "நினைவூட்டல்")],
)
def test_discreet_mode_hides_the_text_in_the_members_language(lang: str, title: str) -> None:
    hidden = push._lock_screen(daily_message(9, lang), discreet=True)
    assert hidden["title"] == title
    assert hidden["body"] == push_text.DISCREET[lang][1]
    assert hidden["url"] == "/check-in"  # a tap still opens the right page


def test_the_coach_title_follows_the_language() -> None:
    calm = proactive.Assessment(signals=[], score=0.2)
    assert _title(calm, "ms") == "💙 Kami Teringatkan Anda"
    assert _title(calm, None) == "💙 Thinking of You"

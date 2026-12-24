"""Push text in the member's language (#197).

English keeps the wording the old Edge Functions sent. Malay and Tamil use
the same words as the bell (src/i18n/{ms,ta}.ts, `notifications.*`), so a
member sees one message on the lock screen and in the app.
"""

from typing import Any

LANGUAGES = ("en", "ms", "ta")


def language(value: Any) -> str:
    """`profiles.preferred_language`, or English for anything else."""
    return value if value in LANGUAGES else "en"


# What a discreet push says on the lock screen (#76).
DISCREET = {
    "en": ("Reminder", "You have something new in the app."),
    "ms": ("Peringatan", "Ada sesuatu yang baharu untuk anda dalam aplikasi."),
    "ta": ("நினைவூட்டல்", "செயலியில் உங்களுக்குப் புதிதாக ஒன்று உள்ளது."),
}

DAILY = {
    "ms": {
        "title": "Masa untuk daftar masuk",
        "start": "Daftar masuk ringkas memulakan hari pemulihan anda.",
        "day": "Hari {day}: teruskan streak anda dengan daftar masuk.",
    },
    "ta": {
        "title": "செக் இன் செய்யும் நேரம்",
        "start": "ஒரு சிறு செக் இன் உங்கள் மீட்பு நாளைத் தொடங்கும்.",
        "day": "நாள் {day}: செக் இன் செய்து உங்கள் ஸ்ட்ரீக்கைத் தொடருங்கள்.",
    },
}

WEEKLY = {
    "ms": {
        "title": "Laporan mingguan anda",
        "stats": "Daftar masuk: {check_ins} · Catatan jurnal: {entries} · Streak: {streak}",
        "great": "Mood anda sangat baik minggu ini.",
        "balanced": "Minggu anda seimbang.",
        "hard": "Minggu ini sukar, dan anda masih di sini.",
    },
    "ta": {
        "title": "உங்கள் வாராந்திர அறிக்கை",
        "stats": "செக் இன்கள்: {check_ins} · டைரி பதிவுகள்: {entries} · ஸ்ட்ரீக்: {streak}",
        "great": "இந்த வாரம் உங்கள் மனநிலை மிகச் சிறப்பாக இருந்தது.",
        "balanced": "இந்த வாரம் சமநிலையாக இருந்தது.",
        "hard": "இது கடினமான வாரம், ஆனாலும் நீங்கள் தொடர்கிறீர்கள்.",
    },
}

MILESTONE = {
    "ms": {
        "title_one": "Hari pertama anda bebas!",
        "title": "{days} hari bebas!",
        "body": "Pencapaian yang patut diraikan. Lihat pencapaian anda.",
    },
    "ta": {
        "title_one": "நிதானமான உங்கள் முதல் நாள்!",
        "title": "{days} நாட்கள் நிதானம்!",
        "body": "கொண்டாட வேண்டிய சாதனை. உங்கள் சாதனைகளைப் பாருங்கள்.",
    },
}

# The coach's check-in (scheduled_check.py). The body is the coach's own
# message, already written in the member's language.
COACH_TITLE = {
    "en": {
        "critical": "💙 We're Here for You",
        "high": "💙 Recovery Check-in",
        "low": "💙 Thinking of You",
    },
    "ms": {
        "critical": "💙 Kami Ada untuk Anda",
        "high": "💙 Semakan Pemulihan",
        "low": "💙 Kami Teringatkan Anda",
    },
    "ta": {
        "critical": "💙 நாங்கள் உங்களுடன் இருக்கிறோம்",
        "high": "💙 மீட்பு நலம் விசாரிப்பு",
        "low": "💙 உங்களை நினைத்துக்கொண்டிருக்கிறோம்",
    },
}


# Community (#292). Never a name: an anonymous post's author gets these, and
# who commented or loved is on the post itself. The comment's own words are
# the body of a comment push; the bell says only that there is one.
COMMUNITY = {
    "en": {
        "comment": "New comment on your post",
        "love_one": "Someone loved your post",
        "love": "{count} people loved your post",
        "love_body": "Your share is lifting others up.",
    },
    "ms": {
        "comment": "Komen baharu pada siaran anda",
        "love_one": "Seseorang menyukai siaran anda",
        "love": "{count} orang menyukai siaran anda",
        "love_body": "Perkongsian anda memberi semangat kepada orang lain.",
    },
    "ta": {
        "comment": "உங்கள் பதிவில் புதிய கருத்து",
        "love_one": "ஒருவர் உங்கள் பதிவை விரும்பினார்",
        "love": "{count} பேர் உங்கள் பதிவை விரும்பினர்",
        "love_body": "உங்கள் பகிர்வு மற்றவர்களுக்கு ஊக்கம் தருகிறது.",
    },
}

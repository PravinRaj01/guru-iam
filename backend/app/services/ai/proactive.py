"""The proactive check (AI_PLAN.md §8): risk signals from the user's own data,
a score, and when it's high enough a short message from the coach that the
dashboard shows as a dialog.

It merges the two Edge Functions, `proactive-check` (on demand, from the
dashboard) and `proactive-check-scheduled` (every 4 hours, ported in #9), so
both now see the same signals. Changes from the old code:
- Inactivity only counts once the account is older than the window: a
  brand-new user hasn't "missed" three days of journaling.
- Not using the coach or the journal, and a milestone coming up, add to the
  score but can't open a check-in on their own. Before, someone who checked
  in every day but never chatted or journaled crossed 0.4 every time.
- The check-in is about the most serious signal, not the first one found.
- Journal sentiment is read as stored now (`label`), and the old `overall`.
- Readings without a stress or sleep value don't count as 0.
- A cooldown applies on demand too: at least an hour, longer for the
  "low" and "medium" frequency settings. The old route made a new check-in
  and a model call every 5 minutes once the last one was dismissed.
- Signals can't fire again and again: each relapse counts once, journal
  sentiment looks at this week only, and only risk (not inactivity) makes a
  check-in urgent enough to skip the frequency cooldown.
"""

import re
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from statistics import mean
from typing import Any, Literal

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ai import AIIntervention
from app.models.chat import ChatMessage
from app.models.journal import JournalEntry
from app.models.profile import Profile
from app.models.recovery import CheckIn, Relapse
from app.models.wearables import BiometricLog
from app.services import health_sharing, llm_gateway
from app.services.ai import prompts
from app.services.ai.features import Outcome, days_sober
from app.services.ai.language import detect_language, prompt_addition
from app.services.ai.safety import sanitize_input
from app.services.ai.tools.data import mood_score
from app.services.llm_gateway import AIError

Severity = Literal["low", "medium", "high", "critical"]
SEVERITY_RANK: dict[str, int] = {"low": 0, "medium": 1, "high": 2, "critical": 3}

THRESHOLD = 0.4
URGENT_SCORE = 0.7
MILESTONES = (7, 14, 30, 60, 90, 180, 365)

# These add to the score but never open a check-in alone (see the docstring).
SUPPORTING = frozenset({"chat_inactivity", "journal_inactivity", "milestone_approaching"})
# Engagement, not risk: they never make a check-in urgent. All of them together
# score 0.75, past URGENT_SCORE, which meant an hourly check-in for anyone who
# only opened the dashboard.
ENGAGEMENT = SUPPORTING | {"missed_check_ins"}

SHOW_PENDING_FOR = timedelta(days=3)
MIN_COOLDOWN = timedelta(hours=1)
FREQUENCY_COOLDOWNS = {
    "low": timedelta(hours=24),
    "medium": timedelta(hours=6),
    "high": MIN_COOLDOWN,
}


@dataclass(frozen=True)
class RiskSignal:
    type: str
    severity: Severity
    weight: float
    description: str


# --- signals ---------------------------------------------------------------------


def _old_enough(profile: Profile | None, now: datetime, window: timedelta) -> bool:
    """Inactivity over `window` only means something once the account is older
    than it."""
    return profile is not None and profile.created_at <= now - window


async def _any(db: AsyncSession, query: Any) -> bool:
    return (await db.scalar(query.limit(1))) is not None


def _negative(sentiment: dict[str, Any] | None) -> bool:
    if not isinstance(sentiment, dict):
        return False
    return sentiment.get("label") == "negative" or sentiment.get("overall") == "negative"


def _milestone(profile: Profile | None) -> int | None:
    if profile is None:
        return None
    days = days_sober(profile)
    return next((m for m in MILESTONES if m - 2 <= days <= m + 1), None)


async def collect_signals(
    db: AsyncSession, user_id: uuid.UUID, profile: Profile | None, now: datetime | None = None
) -> list[RiskSignal]:
    now = now or datetime.now(UTC)
    two_days, three_days = now - timedelta(days=2), now - timedelta(days=3)
    signals: list[RiskSignal] = []

    # Engagement.
    if _old_enough(profile, now, timedelta(days=2)) and not await _any(
        db, select(CheckIn.id).where(CheckIn.user_id == user_id, CheckIn.created_at >= two_days)
    ):
        signals.append(
            RiskSignal("missed_check_ins", "medium", 0.3, "No check-in for 2 or more days")
        )
    if _old_enough(profile, now, timedelta(days=3)) and not await _any(
        db,
        select(ChatMessage.id).where(
            ChatMessage.user_id == user_id,
            ChatMessage.role == "user",
            ChatMessage.created_at >= three_days,
        ),
    ):
        signals.append(
            RiskSignal("chat_inactivity", "medium", 0.25, "Hasn't talked with the coach in 3 days")
        )
    if _old_enough(profile, now, timedelta(days=3)) and not await _any(
        db,
        select(JournalEntry.id).where(
            JournalEntry.user_id == user_id, JournalEntry.created_at >= three_days
        ),
    ):
        signals.append(RiskSignal("journal_inactivity", "low", 0.2, "No journal entry in 3 days"))

    # Mood over the last week: the latest three check-ins.
    moods = (
        await db.scalars(
            select(CheckIn.mood)
            .where(CheckIn.user_id == user_id, CheckIn.created_at >= now - timedelta(days=7))
            .order_by(CheckIn.created_at.desc())
        )
    ).all()
    if len(moods) >= 3 and mean(mood_score(m) for m in moods[:3]) <= 2:
        signals.append(
            RiskSignal("declining_mood", "high", 0.4, "The last three check-in moods were low")
        )

    # Urges over two days.
    urges = (
        await db.scalars(
            select(CheckIn.urge_intensity).where(
                CheckIn.user_id == user_id,
                CheckIn.created_at >= two_days,
                CheckIn.urge_intensity.is_not(None),
            )
        )
    ).all()
    if urges:
        average = mean(urges)
        if average >= 7:
            signals.append(RiskSignal("high_urges", "high", 0.5, "Urges have been strong"))
        elif average >= 5:
            signals.append(
                RiskSignal("moderate_urges", "medium", 0.25, "Some urges in the last 2 days")
            )

    # Wearable readings over two days; a missing value isn't a 0. The reasons
    # below go into the coach's prompt, so Google Health readings count only
    # when the AI may use them (#106).
    readings = (
        await db.execute(
            select(BiometricLog.stress_level, BiometricLog.sleep_hours).where(
                BiometricLog.user_id == user_id,
                BiometricLog.logged_at >= two_days,
                await health_sharing.readings_for_ai(db, user_id),
            )
        )
    ).all()
    stress = [r.stress_level for r in readings if r.stress_level is not None]
    sleep = [float(r.sleep_hours) for r in readings if r.sleep_hours is not None]
    if stress and mean(stress) >= 8:
        signals.append(RiskSignal("high_stress", "high", 0.4, "Stress readings have been high"))
    if sleep and mean(sleep) < 5:
        signals.append(RiskSignal("poor_sleep", "medium", 0.3, "Under 5 hours of sleep on average"))

    # Relapses, once each: a relapse logged before the last check-in has had one.
    # Without this, two relapses (critical, so only the one-hour minimum applies)
    # meant a check-in every hour for up to 90 days.
    last = await last_check_in(db, user_id)
    new_relapse = Relapse.user_id == user_id
    if last is not None:
        new_relapse = new_relapse & (Relapse.created_at > last)
    if await _any(
        db, select(Relapse.id).where(new_relapse, Relapse.relapse_date >= now - timedelta(days=30))
    ):
        signals.append(RiskSignal("recent_relapse", "high", 0.35, "A relapse in the last 30 days"))
    relapses_90 = await db.scalar(
        select(func.count(Relapse.id)).where(
            Relapse.user_id == user_id, Relapse.relapse_date >= now - timedelta(days=90)
        )
    )
    if (relapses_90 or 0) >= 2 and await _any(
        db, select(Relapse.id).where(new_relapse, Relapse.relapse_date >= now - timedelta(days=90))
    ):
        signals.append(
            RiskSignal("multiple_relapses", "critical", 0.5, "Two or more relapses in 90 days")
        )

    # Journal sentiment: two of the last three entries this week negative. With no
    # window, two heavy entries and then silence fired for good.
    sentiments = (
        await db.scalars(
            select(JournalEntry.sentiment)
            .where(
                JournalEntry.user_id == user_id,
                JournalEntry.created_at >= now - timedelta(days=7),
            )
            .order_by(JournalEntry.created_at.desc())
            .limit(3)
        )
    ).all()
    if sum(_negative(s) for s in sentiments) >= 2:
        signals.append(
            RiskSignal(
                "journal_sentiment_decline",
                "medium",
                0.25,
                "Recent journal entries read as negative",
            )
        )

    milestone = _milestone(profile)
    if milestone is not None:
        signals.append(
            RiskSignal(
                "milestone_approaching", "low", 0.15, f"Close to the {milestone}-day milestone"
            )
        )
    return signals


# --- scoring ---------------------------------------------------------------------


@dataclass(frozen=True)
class Assessment:
    signals: list[RiskSignal]
    score: float

    @property
    def needed(self) -> bool:
        if not any(s.type not in SUPPORTING for s in self.signals):
            return False
        return self.score >= THRESHOLD or any(
            SEVERITY_RANK[s.severity] >= SEVERITY_RANK["high"] for s in self.signals
        )

    @property
    def critical(self) -> bool:
        return any(s.severity == "critical" for s in self.signals)

    @property
    def risk(self) -> float:
        """The score without the engagement signals."""
        return min(1.0, sum(s.weight for s in self.signals if s.type not in ENGAGEMENT))

    @property
    def urgent(self) -> bool:
        """Skips the frequency cooldown (not the one-hour minimum)."""
        return self.critical or self.risk >= URGENT_SCORE

    @property
    def primary(self) -> RiskSignal | None:
        """The most serious signal: by severity, then weight."""
        if not self.signals:
            return None
        return max(self.signals, key=lambda s: (SEVERITY_RANK[s.severity], s.weight))

    @property
    def kind(self) -> str:
        """The log row's intervention type, as the scheduled function named it."""
        if self.critical:
            return "critical_outreach"
        if self.urgent:
            return "high_priority_check_in"
        return self.primary.type if self.primary else "proactive_check"


def assess(signals: list[RiskSignal]) -> Assessment:
    return Assessment(signals, round(min(1.0, sum(s.weight for s in signals)), 2))


def suggested_actions(signals: list[RiskSignal]) -> list[str]:
    types = {s.type for s in signals}
    wanted = {
        "try_coping_tool": bool(types & {"high_urges", "moderate_urges"}),
        "talk_to_coach": bool(
            types
            & {
                "declining_mood",
                "high_stress",
                "chat_inactivity",
                "recent_relapse",
                "multiple_relapses",
            }
        ),
        "write_journal": bool(types & {"journal_inactivity", "journal_sentiment_decline"}),
        "do_check_in": "missed_check_ins" in types,
        "try_meditation": "poor_sleep" in types,
    }
    # Most relevant first: coping and the coach before the rest.
    order = ("try_coping_tool", "talk_to_coach", "do_check_in", "try_meditation", "write_journal")
    actions = [a for a in order if wanted[a]]
    return actions or ["talk_to_coach", "do_check_in"]


# --- cooldown --------------------------------------------------------------------


def _prefs(profile: Profile | None) -> dict[str, Any]:
    raw = profile.notification_preferences if profile else None
    return raw if isinstance(raw, dict) else {}  # JSONB: could be anything


def frequency(profile: Profile | None) -> str:
    value = _prefs(profile).get("proactive_frequency")
    return value if value in FREQUENCY_COOLDOWNS else "medium"


def enabled(profile: Profile | None) -> bool:
    return _prefs(profile).get("proactive_enabled") is not False


async def cooling_down(
    db: AsyncSession,
    user_id: uuid.UUID,
    profile: Profile | None,
    assessment: Assessment,
    now: datetime | None = None,
) -> bool:
    """True when the last check-in (of any kind) is too recent for a new one."""
    now = now or datetime.now(UTC)
    last = await last_check_in(db, user_id)
    if last is None:
        return False
    wait = MIN_COOLDOWN if assessment.urgent else FREQUENCY_COOLDOWNS[frequency(profile)]
    return last > now - wait


async def last_check_in(db: AsyncSession, user_id: uuid.UUID) -> datetime | None:
    """When the coach last checked in (of any kind, answered or not)."""
    return await db.scalar(
        select(func.max(AIIntervention.created_at)).where(AIIntervention.user_id == user_id)
    )


async def pending(
    db: AsyncSession, user_id: uuid.UUID, now: datetime | None = None
) -> AIIntervention | None:
    """The latest check-in the user hasn't answered, if it's recent enough to
    still fit: one from weeks ago would talk about "the last couple of days"."""
    since = (now or datetime.now(UTC)) - SHOW_PENDING_FOR
    return await db.scalar(
        select(AIIntervention)
        .where(
            AIIntervention.user_id == user_id,
            AIIntervention.was_acknowledged.is_(False),
            AIIntervention.created_at >= since,
        )
        .order_by(AIIntervention.created_at.desc())
        .limit(1)
    )


async def claim(db: AsyncSession, user_id: uuid.UUID) -> bool:
    """One check at a time per user, so two open tabs can't both make a
    check-in. Held until the transaction ends; False when another request
    holds it."""
    return bool(
        await db.scalar(
            text("SELECT pg_try_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": f"proactive-check:{user_id}"},
        )
    )


# --- the message -----------------------------------------------------------------

_MARKDOWN = re.compile(r"(\*\*|__|^#+\s*|^\s*[-*]\s+)", re.MULTILINE)


def _usable(text: str) -> str | None:
    """Plain text for the dialog: no wrapping quotes, no markdown markers."""
    message = _MARKDOWN.sub("", text.strip().strip("\"'“”")).strip()
    message = re.sub(r"\n{3,}", "\n\n", message)
    return message if 20 <= len(message) <= 1200 else None


def _name(profile: Profile | None) -> str:
    """Signup stores "Anonymous" when no pseudonym is given; that isn't a name."""
    name = sanitize_input(profile.pseudonym if profile else None, 40)
    return name if name and name.lower() != "anonymous" else "Friend"


def fallback_message(profile: Profile | None) -> str:
    return prompts.PROACTIVE_FALLBACK.format(name=_name(profile))


async def message(
    profile: Profile | None,
    assessment: Assessment,
    deadline: llm_gateway.Deadline | None = None,
) -> Outcome[str]:
    """The coach's words for this check-in, on the content chain; a fixed
    message when no model answers. The scheduled check passes one deadline
    for its whole run."""
    primary = assessment.primary.type if assessment.primary else ""
    language = detect_language("", profile.preferred_language if profile else None)
    system = prompts.proactive_system(
        name=_name(profile), primary=primary, urgent=assessment.urgent
    ) + prompt_addition(language)
    try:
        completion = await llm_gateway.complete(
            [
                {"role": "system", "content": system},
                {
                    "role": "user",
                    "content": prompts.proactive_request(
                        [(s.description, s.severity) for s in assessment.signals]
                    ),
                },
            ],
            llm_gateway.chain("content"),
            max_tokens=500,
            temperature=0.7,
            time_limit=10,
            deadline=deadline or llm_gateway.Deadline(15),
        )
    except AIError as exc:
        return Outcome(fallback_message(profile), error=exc)
    text = _usable(completion.text)
    if text is None:
        return Outcome(fallback_message(profile), error=AIError("reply was not a usable message"))
    return Outcome(text, completion)


def new_intervention(user_id: uuid.UUID, assessment: Assessment, text: str) -> AIIntervention:
    primary = assessment.primary
    return AIIntervention(
        user_id=user_id,
        trigger_type=primary.type if primary else "proactive_check",
        risk_score=Decimal(str(assessment.score)),
        message=text,
        suggested_actions=suggested_actions(assessment.signals),
    )

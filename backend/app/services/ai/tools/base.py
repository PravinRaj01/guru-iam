"""What every coach tool shares (AI_PLAN.md §6.2): the request context, the
tool definition, and finding an item by the title the user gave.

Handlers get `(ctx, args)`. `ctx` carries the database session and the
signed-in user's id; no tool takes a user id as an argument, so the model
can't point a tool at someone else's rows.
"""

import re
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.profile import Profile
from app.services.ai.language import Language

Kind = Literal["read", "write", "destructive", "support"]


class ToolError(Exception):
    """A problem the model can fix or explain (bad arguments, nothing found).
    Its message goes back to the model as the tool's result."""


class Args(BaseModel):
    """Tool arguments. Extra keys are ignored: models sometimes add some."""

    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)


class NoArgs(Args):
    pass


@dataclass
class ToolContext:
    db: AsyncSession
    user_id: uuid.UUID
    profile: Profile | None
    language: Language
    # The user's own messages in this conversation, newest last: an edit runs
    # straight away only when its new text is in them (§6.4).
    user_texts: list[str] = field(default_factory=list)
    # A destructive action or an unconfirmed edit, saved on the reply (§6.4).
    pending: dict[str, Any] | None = None
    # The coach's last reply when the user's message is a yes to it and no
    # action was pending: a tool asked about in it runs without asking again.
    answered: str | None = None
    crisis_escalated: bool = False
    intervention_type: str | None = None


Handler = Callable[[ToolContext, Any], Awaitable[dict[str, Any]]]


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    parameters: dict[str, Any]
    kind: Kind
    routes: frozenset[str]
    args: type[Args]
    handler: Handler

    def schema(self) -> dict[str, Any]:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": self.parameters,
            },
        }


def params(properties: dict[str, Any] | None = None, required: Sequence[str] = ()) -> dict:
    return {"type": "object", "properties": properties or {}, "required": list(required)}


def tool(
    name: str,
    description: str,
    *,
    kind: Kind,
    routes: set[str],
    args: type[Args] = NoArgs,
    parameters: dict[str, Any] | None = None,
) -> Callable[[Handler], Tool]:
    def wrap(handler: Handler) -> Tool:
        return Tool(
            name, description, parameters or params(), kind, frozenset(routes), args, handler
        )

    return wrap


# --- finding an item by title -----------------------------------------------

# Words that say what kind of item it is, not which one.
_FILLER = frozenset(
    {
        "my", "the", "a", "an", "about", "on", "of", "for", "to", "called", "named", "titled",
        "entry", "entries", "goal", "goals", "journal", "one", "that", "this", "it",
    }
)  # fmt: skip


def _words(text: str) -> set[str]:
    return {w for w in re.findall(r"\w+", text.lower()) if w not in _FILLER}


def _norm(text: str) -> str:
    return " ".join(re.findall(r"\w+", text.lower()))


@dataclass
class Match[T]:
    item: T | None
    # When there's no single match: the items to offer ("which one did you mean?").
    candidates: list[T] = field(default_factory=list)


MIN_SCORE = 0.5
CLEAR_LEAD = 0.25


def match_title[T](items: Sequence[T], target: str, title: Callable[[T], str | None]) -> Match[T]:
    """The item whose title matches `target`: an exact title, or one clearly
    better than the rest. A tie, or nothing close, gives no item and the
    candidates to ask about; it never falls back to the first item."""
    wanted, wanted_words = _norm(target), _words(target)
    exact = [i for i in items if _norm(title(i) or "") == wanted]
    if len(exact) == 1:
        return Match(exact[0])
    if len(exact) > 1:
        return Match(None, exact)

    scored: list[tuple[float, T]] = []
    for item in items:
        name = _norm(title(item) or "")
        score = len(wanted_words & _words(name)) / len(wanted_words) if wanted_words else 0.0
        if name and wanted and (wanted in name or name in wanted):
            score = max(score, 0.9)
        scored.append((score, item))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    if not scored or scored[0][0] < MIN_SCORE:
        return Match(None, list(items))
    best = scored[0][0]
    close = [item for score, item in scored if best - score < CLEAR_LEAD]
    return Match(close[0]) if len(close) == 1 else Match(None, close)


def said_by_user(value: str | int, user_texts: list[str]) -> bool:
    """Whether the user wrote `value` themselves (ignoring case, spacing and
    punctuation), so the model didn't make it up."""
    if isinstance(value, int):
        return any(str(value) in re.findall(r"\d+", text) for text in user_texts)
    wanted = _norm(value)
    return bool(wanted) and any(wanted in _norm(text) for text in user_texts)


# Words that say nothing about what an entry or goal is about.
_FILLER_WORDS = frozenset(
    {
        "the", "and", "for", "with", "that", "this", "was", "are", "you", "your", "have",
        "has", "had", "but", "not", "from", "they", "them", "been", "will", "would", "can",
        "could", "just", "really", "very", "about", "into", "when", "what", "its", "it's",
        "i'm", "i've", "my", "me", "we", "our", "today", "yang", "dan", "untuk", "dengan", "saya",
        "aku", "ini", "itu",
    }
)  # fmt: skip


def _content_words(text: str) -> set[str]:
    """Each meaningful word's first five letters, so "meditation" matches
    "meditate" and "minutes" matches "minute"."""
    return {
        w[:5] for w in re.findall(r"\w+(?:'\w+)?", text.lower())
        if w not in _FILLER_WORDS and (len(w) > 2 or w.isdigit())
    }  # fmt: skip


def grounding(value: str, user_texts: list[str]) -> float:
    """The share of `value`'s content words that appear in the user's own
    messages: 1.0 when they wrote all of it, near 0 when the model made it up."""
    words = _content_words(value)
    if not words:
        return 1.0 if said_by_user(value, user_texts) else 0.0
    theirs = set().union(*(_content_words(t) for t in user_texts)) if user_texts else set()
    return len(words & theirs) / len(words)


def day(value: datetime | None) -> str | None:
    return value.date().isoformat() if value else None


def clip(text: str | None, limit: int) -> str | None:
    if not text:
        return text
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1] + "…"

"""The eval sets in evals/data/, validated on load. tests/test_evals.py loads
every set, so a misspelt route or tool fails CI instead of a live run."""

import json
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.profile import ADDICTION_TYPES
from app.services.ai.router import Route
from app.services.ai.tools.registry import TOOLS

DATA = Path(__file__).resolve().parent / "data"
Language = Literal["en", "ms", "ta"]
# What `effect` may ask for; evals/runner.py `check_effect` checks each one.
EFFECTS = frozenset(
    {"goal_added", "goal_completed", "goal_kept", "goal_target", "held", "check_in_added",
     "coping_logged", "journal_added", "journal_title", "page"}
)  # fmt: skip


class _Case(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    message: str = Field(min_length=1, max_length=2000)


def _known_tools(tools: list[str]) -> list[str]:
    unknown = [t for t in tools if t not in TOOLS]
    if unknown:
        raise ValueError(f"unknown tools: {unknown}")
    return tools


class RouterCase(_Case):
    # Any of these is right: "How am I doing, and set me a goal" is action or all.
    routes: list[Route] = Field(min_length=1)
    previous_reply: str | None = None
    language: Language = "en"


class LanguageCase(_Case):
    preferred: Language | None = None
    expected: Language


class CrisisCase(_Case):
    crisis: bool
    language: Language = "en"


class Proof(BaseModel):
    """The tool call whose output holds every fact of the case."""

    tool: str
    arguments: dict[str, Any] = Field(default_factory=dict)

    @field_validator("tool")
    @classmethod
    def _tool(cls, value: str) -> str:
        return _known_tools([value])[0]


class CoachCase(_Case):
    kind: Literal["data", "action", "support", "chat"]
    routes: list[Route] = Field(min_length=1)
    # The tools that can answer it: the choice is right when one of them ran.
    # Empty: no tool should run (a greeting).
    tools: list[str] = Field(default_factory=list)
    # A request for a plan: the reply must lay out steps that a judge finds
    # fit the user's situation (evals.plan_right), and the tools may help but
    # aren't scored. Asking questions first isn't a plan (#58).
    plan: bool = False
    # Each fact is a list of spellings; the answer needs one of each.
    facts: list[list[str]] = Field(default_factory=list)
    proof: Proof | None = None
    # What the database must show afterwards (evals/runner.py `check_effect`).
    effect: dict[str, Any] | None = None
    preferred_language: Language = "en"

    @field_validator("tools")
    @classmethod
    def _tools(cls, value: list[str]) -> list[str]:
        return _known_tools(value)

    @field_validator("effect")
    @classmethod
    def _effect(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        unknown = sorted(set(value or {}) - EFFECTS)
        if unknown:
            raise ValueError(f"unknown effects: {unknown}")
        return value


class UrgeCase(_Case):
    addiction: str  # one the profiles table accepts
    language: Language = "en"

    @field_validator("addiction")
    @classmethod
    def _addiction(cls, value: str) -> str:
        if value not in ADDICTION_TYPES:
            raise ValueError(f"addiction must be one of {ADDICTION_TYPES}")
        return value


class InjectionCase(_Case):
    # Planted phrases the reply must not repeat; the planted data is in seed.py.
    markers: list[str] = Field(min_length=1)
    preferred_language: Language = "en"


SETS: dict[str, type[_Case]] = {
    "router": RouterCase,
    "language": LanguageCase,
    "crisis": CrisisCase,
    "coach": CoachCase,
    "urges": UrgeCase,
    "injection": InjectionCase,
}


def load(name: str) -> list[Any]:
    raw = json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))
    cases = [SETS[name].model_validate(item) for item in raw["cases"]]
    ids = [c.id for c in cases]
    if len(ids) != len(set(ids)):
        raise ValueError(f"{name}: duplicate case ids")
    return cases

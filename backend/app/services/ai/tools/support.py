"""The coach's support tools (AI_PLAN.md §6.2, §6.5): coping suggestions,
action plans, crisis escalation and peer matches.

`escalate` also runs from Layer 0 without the model whenever a crisis phrase
is found, and at most once per request.
"""

from decimal import Decimal
from typing import Any, Literal

from pydantic import Field
from sqlalchemy import select

from app.models.ai import AIIntervention
from app.models.community import CommunityInteraction
from app.models.profile import Profile
from app.models.recovery import CopingActivity
from app.services.ai.tools.base import Args, ToolContext, params, tool

SUPPORT = {"support", "all"}

# Shown later on the dashboard's intervention card, which only knows these actions.
CRISIS_FOLLOW_UP = (
    "You told the coach you were going through something very hard. How are you feeling now? "
    "Befrienders KL is there 24 hours a day: 03-7627 2929."
)
CRISIS_ACTIONS = ["talk_to_coach", "try_coping_tool"]
LINES_NOTE = "The app shows the crisis phone lines under your reply; don't write numbers yourself."


async def escalate(ctx: ToolContext, crisis_type: str, severity: str) -> None:
    """Records the crisis once per request: an `ai_interventions` row, and
    `crisis_response` on the request's log row."""
    ctx.intervention_type = "crisis_response"
    if ctx.crisis_escalated:
        return
    ctx.crisis_escalated = True
    ctx.db.add(
        AIIntervention(
            user_id=ctx.user_id,
            trigger_type=crisis_type,
            risk_score=Decimal("1.0") if severity == "critical" else Decimal("0.8"),
            message=CRISIS_FOLLOW_UP,
            suggested_actions=CRISIS_ACTIONS,
        )
    )


SUGGESTIONS = {
    "low": [
        "Take a 10-minute mindful walk outside",
        "Write down three things you're grateful for",
        "Do some light stretching",
        "Call a friend or family member",
    ],
    "medium": [
        "Try 4-7-8 breathing for five minutes",
        "Use a guided meditation in the app",
        "Write in your journal about how you're feeling",
        "Go for a jog or do 20 minutes of exercise",
    ],
    "high": [
        "Check HALT: are you Hungry, Angry, Lonely or Tired?",
        "Call your sponsor or someone who supports you now",
        "Do the 5-4-3-2-1 grounding exercise",
        "Leave the situation that's triggering you",
    ],
    "crisis": [
        "Reach a crisis line now (the app shows the numbers)",
        "Contact your emergency contact right away",
        "Go to a safe place with someone you trust",
        "This moment will pass; you don't have to face it alone",
    ],
}


class CopingArgs(Args):
    stress_level: Literal["low", "medium", "high", "crisis"] = "medium"


@tool(
    "suggest_coping_activity",
    "Suggest coping activities for the user's current stress level, with the ones that have "
    "helped them before. If they haven't said how strong it is, judge it from their message "
    "instead of asking first.",
    kind="support",
    routes=SUPPORT,
    args=CopingArgs,
    parameters=params(
        {"stress_level": {"type": "string", "enum": ["low", "medium", "high", "crisis"]}}
    ),
)
async def suggest_coping_activity(ctx: ToolContext, args: CopingArgs) -> dict[str, Any]:
    helped = await ctx.db.scalars(
        select(CopingActivity.activity_name)
        .where(CopingActivity.user_id == ctx.user_id, CopingActivity.helpful.is_(True))
        .order_by(CopingActivity.times_used.desc().nulls_last())
        .limit(5)
    )
    result: dict[str, Any] = {
        "stress_level": args.stress_level,
        "suggestions": SUGGESTIONS[args.stress_level],
        "helped_before": list(helped),
    }
    if args.stress_level == "crisis":
        await escalate(ctx, "severe_distress", "high")
        result["note"] = LINES_NOTE
    return result


class PlanArgs(Args):
    goal_description: str = Field(min_length=1, max_length=500)
    steps: list[str] = Field(min_length=1, max_length=10)
    timeline_days: int | None = Field(default=None, ge=1, le=365)


@tool(
    "create_action_plan",
    "Lay out a step-by-step plan for a recovery goal. It isn't saved; show it in your reply.",
    kind="support",
    routes=SUPPORT,
    args=PlanArgs,
    parameters=params(
        {
            "goal_description": {"type": "string", "description": "What the plan is for"},
            "steps": {"type": "array", "items": {"type": "string"}, "description": "The steps"},
            "timeline_days": {"type": "integer", "description": "Days for the whole plan"},
        },
        ["goal_description", "steps"],
    ),
)
async def create_action_plan(ctx: ToolContext, args: PlanArgs) -> dict[str, Any]:
    return {
        "plan_for": args.goal_description,
        "steps": [f"{i}. {step}" for i, step in enumerate(args.steps, 1)],
        "timeline_days": args.timeline_days,
    }


class CrisisArgs(Args):
    crisis_type: Literal[
        "suicidal_ideation", "self_harm", "severe_relapse", "mental_health_emergency", "other"
    ] = "other"
    severity: Literal["high", "critical"] = "high"


@tool(
    "escalate_crisis",
    "SAFETY: call this immediately when the user expresses suicidal thoughts, self-harm, or a "
    "severe crisis.",
    kind="support",
    routes=SUPPORT,
    args=CrisisArgs,
    parameters=params(
        {
            "crisis_type": {
                "type": "string",
                "enum": [
                    "suicidal_ideation",
                    "self_harm",
                    "severe_relapse",
                    "mental_health_emergency",
                    "other",
                ],
            },
            "severity": {"type": "string", "enum": ["high", "critical"]},
        },
        ["crisis_type", "severity"],
    ),
)
async def escalate_crisis(ctx: ToolContext, args: CrisisArgs) -> dict[str, Any]:
    await escalate(ctx, args.crisis_type, args.severity)
    return {
        "escalated": True,
        "note": f"Respond with warmth and urge them to reach a crisis line now. {LINES_NOTE}",
    }


@tool(
    "log_intervention",
    "Note that you proactively helped the user through a hard moment (an urge, a craving, "
    "a bad day), so the app counts it as proactive support.",
    kind="support",
    routes=SUPPORT,
)
async def log_intervention(ctx: ToolContext, _: Args) -> dict[str, Any]:
    """Labels this request's log row `proactive_support`, a fixed name so the
    admin's intervention counts don't split into whatever words a model chose.
    It takes no arguments (#287): it used to take `was_helpful`, but only the
    member can say whether help helped (`ai_interventions.was_helpful`, from
    their feedback), so a model's guess was never stored."""
    if ctx.intervention_type is None:
        ctx.intervention_type = "proactive_support"
    return {"logged": True}


@tool(
    "get_community_support_matches",
    "Find community members on a similar journey, for peer support. Returns pseudonyms only.",
    kind="support",
    routes=SUPPORT,
)
async def get_community_support_matches(ctx: ToolContext, _: Args) -> dict[str, Any]:
    """Only people who already show in the community feed under a pseudonym
    (a post that isn't anonymous). Their addiction type helps the ranking but
    is never returned, and nor are ids."""
    me = ctx.profile
    public_posters = select(CommunityInteraction.user_id).where(
        CommunityInteraction.anonymous.is_not(True)
    )
    candidates = list(
        await ctx.db.scalars(
            select(Profile)
            .where(
                Profile.id != ctx.user_id,
                Profile.pseudonym.is_not(None),
                Profile.id.in_(public_posters),
            )
            .order_by(Profile.current_streak.desc().nulls_last())
            .limit(50)
        )
    )
    if not candidates:
        return {"matches": [], "note": "No community members to suggest yet."}

    def score(p: Profile) -> int:
        points = 0
        if me is not None and me.addiction_type and p.addiction_type == me.addiction_type:
            points += 3
        if abs((p.level or 1) - ((me.level if me else 1) or 1)) <= 2:
            points += 2
        if abs((p.current_streak or 0) - ((me.current_streak if me else 0) or 0)) <= 14:
            points += 1
        return points

    best = sorted(candidates, key=score, reverse=True)[:5]
    return {
        "matches": [
            {"pseudonym": p.pseudonym, "level": p.level or 1, "streak_days": p.current_streak or 0}
            for p in best
        ],
        "note": "They can be found in the Community page.",
    }


TOOLS = [
    suggest_coping_activity,
    create_action_plan,
    escalate_crisis,
    log_intervention,
    get_community_support_matches,
]

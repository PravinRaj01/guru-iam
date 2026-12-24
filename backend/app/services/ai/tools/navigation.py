"""The coach's button to a page in the app (#280). The app and web have no
addresses the model could link to, so instead of writing one it calls
`show_app_page`; the reply's metadata lists the pages (`pages`) and both
clients show a button for each under the reply."""

from typing import Any, Literal

from app.services.ai.tools.base import Args, ToolContext, params, tool

# Kept in step with CoachDestination in packages/shared/src/logic/coachActions.ts.
PAGES = (
    "journal",
    "goals",
    "coping",
    "check_in",
    "progress",
    "achievements",
    "health",
    "community",
    "reminders",
)
Page = Literal[
    "journal",
    "goals",
    "coping",
    "check_in",
    "progress",
    "achievements",
    "health",
    "community",
    "reminders",
]


class PageArgs(Args):
    page: Page


@tool(
    "show_app_page",
    "Put a button under your reply that opens a page in the app. Call it when the user asks "
    "for a page, a link or a button, or to be taken somewhere in the app. Pages: journal, "
    "goals, coping (coping tools, breathing and guided meditations), check_in (daily "
    "check-in), progress (mood and urge charts), achievements, health (sleep, steps, heart "
    "rate), community and reminders (Settings, under Reminders). Never write a link or web "
    "address yourself.",
    kind="read",
    routes={"data", "action", "support", "all"},
    args=PageArgs,
    parameters=params({"page": {"type": "string", "enum": list(PAGES)}}, required=["page"]),
)
async def show_app_page(ctx: ToolContext, args: PageArgs) -> dict[str, Any]:
    return {
        "shown": True,
        "page": args.page,
        "note": "The app shows a button to this page under your reply. Mention it in a few "
        "words; don't write a link or web address.",
    }


TOOLS = (show_app_page,)

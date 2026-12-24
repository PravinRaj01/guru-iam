"""The tool catalogue and the code that runs one tool call (AI_PLAN.md §6.2).

Routes get the same subsets as the Edge Function, with two read tools added
to `action` (active goals and recent entries), so the model can look up the
exact title before changing something. `translate_response` is gone: Layer 2
already picks the language.
"""

import json
import logging
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError

from app.services import tracing
from app.services.ai.tools import actions, data, navigation, support
from app.services.ai.tools.base import Tool, ToolContext, ToolError

logger = logging.getLogger(__name__)

TOOLS: dict[str, Tool] = {
    t.name: t for t in (*data.TOOLS, *actions.TOOLS, *support.TOOLS, *navigation.TOOLS)
}

MAX_RESULT_CHARS = 4000
MAX_TOOL_ERRORS = 2


def tools_for(route: str) -> list[Tool]:
    return [t for t in TOOLS.values() if route in t.routes]


@dataclass
class ToolUse:
    name: str
    arguments: dict[str, Any]
    ok: bool
    cached: bool
    result: dict[str, Any]


class ToolRunner:
    """Runs the calls of one request: repeated calls are answered from a
    cache, and a tool that fails twice is off for the rest of the request."""

    def __init__(self, ctx: ToolContext, allowed: list[Tool]):
        self.ctx = ctx
        self.allowed = {t.name for t in allowed}
        self.cache: dict[str, dict[str, Any]] = {}
        self.errors: dict[str, int] = {}
        self.uses: list[ToolUse] = []

    async def run(self, name: str, arguments: dict[str, Any]) -> str:
        """The tool's result as the JSON text sent back to the model."""
        key = f"{name}:{json.dumps(arguments, sort_keys=True, default=str)}"
        if key in self.cache:
            result, ok, cached = self.cache[key], "error" not in self.cache[key], True
        elif self.errors.get(name, 0) >= MAX_TOOL_ERRORS:
            result = {"error": f"{name} isn't available for the rest of this answer."}
            ok, cached = False, False
        else:
            result, ok, cached = await self._call(name, arguments), True, False
            ok = "error" not in result
            if not ok:
                self.errors[name] = self.errors.get(name, 0) + 1
            self.cache[key] = result
        self.uses.append(ToolUse(name, arguments, ok, cached, result))
        return json.dumps(result, default=str, ensure_ascii=False)[:MAX_RESULT_CHARS]

    async def _call(self, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        tool = TOOLS.get(name)
        if tool is None or name not in self.allowed:
            return {"error": f"There is no tool called {name} here."}
        try:
            args = tool.args.model_validate(arguments)
        except ValidationError as exc:
            problems = "; ".join(
                f"{'.'.join(str(p) for p in e['loc']) or 'arguments'}: {e['msg']}"
                for e in exc.errors()
            )
            return {"error": f"Invalid arguments: {problems}"}

        # No arguments or results in the span: they can hold journal text (§9).
        span = tracing.current_trace().span(f"tool:{name}", type="tool", input={"tool": name})
        try:
            # A savepoint per call: a failed write is undone without breaking
            # the request's transaction.
            async with self.ctx.db.begin_nested():
                result = await tool.handler(self.ctx, args)
        except ToolError as exc:
            span.end(metadata={"ok": False})
            return {"error": str(exc)}
        except Exception as exc:
            logger.exception("Coach tool %s failed", name)
            span.fail(exc).end()
            return {"error": f"{name} failed; answer without it."}
        span.end(metadata={"ok": True})
        return result

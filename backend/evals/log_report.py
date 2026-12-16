"""Reliability from production: what the AI log (`ai_observability_logs`) says
about the last N days (AI_PLAN.md §9 and §11). Read-only.

    cd backend
    python -m evals.log_report                  # last 7 days, the database in backend/.env
    python -m evals.log_report --days 30 --show-messages

It reports, per feature and per model: requests, errors, latency (p50/p95) and
tokens; how often an answer came only after an entry failed, and why; and how
often the coach's router and the keyword heuristic disagree. Those rows are
where new router eval cases come from: `--show-messages` prints their first
100 characters. That is users' own text, so it stays off unless asked for and
never goes into a file in the repository.
"""

import argparse
import asyncio
import json
import re
import sys
from collections import Counter
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select

from app.db.session import SessionLocal
from app.models.ai import AIObservabilityLog as Log
from app.services.ai import evals

FAILED_ATTEMPT = re.compile(r"^(?P<label>[^:]+:[^:]+?): (?P<kind>[a-z-]+)")


def failure_kinds(fallback_from: str | None) -> list[str]:
    """`groq:openai/gpt-oss-120b: rate-limit (HTTP 429); gemini:...: timeout`
    gives ["groq:openai/gpt-oss-120b rate-limit", "gemini:... timeout"]."""
    kinds = []
    for part in (fallback_from or "").split("; "):
        match = FAILED_ATTEMPT.match(part.strip())
        if match:
            kinds.append(f"{match['label']} {match['kind']}")
    return kinds


def summarize(rows: list[dict[str, Any]], *, show_messages: bool = False) -> dict[str, Any]:
    def block(group: list[dict[str, Any]]) -> dict[str, Any]:
        answered = [r for r in group if r["model_used"]]
        return {
            "requests": len(group),
            "errors": sum(r["error_message"] is not None and not r["model_used"] for r in group),
            "after_a_failure": sum(bool(r["fallback_from"]) for r in answered),
            "latency_ms": evals.latency(
                [r["response_time_ms"] for r in group if r["response_time_ms"] is not None]
            ),
            "tokens": sum((r["input_tokens"] or 0) + (r["output_tokens"] or 0) for r in group),
        }

    by_function: dict[str, list[dict[str, Any]]] = {}
    by_model: dict[str, list[dict[str, Any]]] = {}
    failures: Counter[str] = Counter()
    for row in rows:
        by_function.setdefault(row["function_name"], []).append(row)
        if row["model_used"]:
            by_model.setdefault(row["model_used"], []).append(row)
        failures.update(failure_kinds(row["fallback_from"]))

    routed = [r for r in rows if r["router_category"] and r["router_heuristic"]]
    disagree = [r for r in routed if r["router_category"] != r["router_heuristic"]]
    report: dict[str, Any] = {
        "rows": len(rows),
        "by_function": {name: block(group) for name, group in sorted(by_function.items())},
        "by_model": {name: block(group) for name, group in sorted(by_model.items())},
        "failed_attempts": dict(failures.most_common()),
        "routes": dict(Counter(r["router_category"] for r in rows if r["router_category"])),
        "router_vs_heuristic": {
            "both_present": len(routed),
            "disagree": len(disagree),
            "pairs": dict(
                Counter(f"{r['router_heuristic']} -> {r['router_category']}" for r in disagree)
            ),
        },
        "interventions": dict(
            Counter(r["intervention_type"] for r in rows if r["intervention_type"])
        ),
    }
    if show_messages:
        report["router_vs_heuristic"]["messages"] = [
            {
                "heuristic": r["router_heuristic"],
                "router": r["router_category"],
                "message": r["input_summary"],
            }
            for r in disagree
        ]
    return report


async def fetch(days: int) -> list[dict[str, Any]]:
    columns = (
        Log.function_name,
        Log.model_used,
        Log.error_message,
        Log.fallback_from,
        Log.response_time_ms,
        Log.input_tokens,
        Log.output_tokens,
        Log.router_category,
        Log.router_heuristic,
        Log.intervention_type,
        Log.input_summary,
    )
    since = datetime.now(UTC) - timedelta(days=days)
    async with SessionLocal() as db:
        result = await db.execute(select(*columns).where(Log.created_at >= since))
        return [dict(row._mapping) for row in result]


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(
        prog="python -m evals.log_report", description=__doc__.split("\n")[0]
    )
    p.add_argument("--days", type=int, default=7)
    p.add_argument(
        "--show-messages",
        action="store_true",
        help="print the first 100 characters of messages the router and heuristic "
        "disagree on (users' own text)",
    )
    args = p.parse_args()
    rows = asyncio.run(fetch(args.days))
    print(
        json.dumps(summarize(rows, show_messages=args.show_messages), indent=2, ensure_ascii=False)
    )


if __name__ == "__main__":
    main()

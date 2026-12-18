"""Runs the coach's evals against the real models (AI_PLAN.md §11).

    cd backend
    python -m evals.run --json evals/results/run.json          # every set, default chains
    python -m evals.run --sets router --per-entry              # each router entry alone
    python -m evals.run --sets coach --entry gemini:gemini-3.5-flash-lite
    python -m evals.run --endpoint https://host/v1 --model NAME  # an own model; key in EVAL_API_KEY
    python -m evals.run --rescore evals/results/run.json       # score a saved run again
    python -m evals.run --rescore evals/results/run.json --rejudge --json evals/results/run.json

The coach runs in this process as POST /ai/chat runs it (agent.run), with the
provider keys from backend/.env, against a local database that is never Neon:
EVAL_DATABASE_URL, or else the test database's name with `_evals` added,
created and migrated here. Each case gets a fresh seeded user (evals/seed.py),
deleted afterwards.

Free tiers: Groq allows each gpt-oss model 100 requests a day (a full run
needs about 85 on 120b and 95 on 20b, so split the sets across days) and
about 8,000 tokens a minute, two or three tool calls. --pause spaces the coach
turns (30 s, so each sees the chain as one user would; lower it to measure a
busy minute) and --budget-wait lets the gateway wait for the per-minute budget
instead of passing a request down the chain. A full run takes about 45 minutes.
"""

import argparse
import asyncio
import os
import re
import secrets
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

from dotenv import dotenv_values

BACKEND = Path(__file__).resolve().parent.parent
# The router runs last: its quick calls are the likeliest to hit a per-minute
# limit, and that mustn't spill into the coach's numbers.
SETS = ("language", "crisis", "coach", "urges", "injection", "router")
DEFAULT_JUDGE = "gemini:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="python -m evals.run", description=__doc__.split("\n")[0])
    p.add_argument("--sets", default=",".join(SETS), help="comma-separated: " + ", ".join(SETS))
    p.add_argument("--cases", help="only these case ids, comma-separated")
    p.add_argument("--per-entry", action="store_true", help="router: each entry of the chain alone")
    p.add_argument("--entry", help="provider:model for every chain a coach turn uses")
    p.add_argument("--endpoint", help="an OpenAI-compatible base URL (ends in /v1)")
    p.add_argument("--model", help="the model name at --endpoint")
    p.add_argument("--json-mode", action="store_true", help="the endpoint supports JSON mode")
    p.add_argument("--judge", default=DEFAULT_JUDGE, help="the judge's chain")
    p.add_argument("--no-judge", action="store_true", help="skip the model-judged scores")
    # One person doesn't send a message every few seconds: 30 s keeps each turn
    # inside Groq's free per-minute token budget, as a lone user's would be.
    p.add_argument("--pause", type=float, default=30.0, help="seconds between coach turns")
    # At 2 s, Groq and Gemini answered the router eval with per-minute 429s; at
    # 5 s, 16 of gpt-oss-20b's 40 did. 7 s keeps one entry under its 10 a minute.
    p.add_argument("--router-pause", type=float, default=7.0, help="seconds between router cases")
    p.add_argument(
        "--budget-wait",
        type=float,
        default=20.0,
        help="seconds the gateway may wait for a model's per-minute budget",
    )
    p.add_argument("--json", help="write every row and the summary to this file")
    p.add_argument("--rescore", help="score this saved run again; no model is called")
    p.add_argument(
        "--rejudge",
        action="store_true",
        help="with --rescore: judge again the rows whose judge failed or wrote the reply",
    )
    args = p.parse_args(argv)
    args.sets = [s.strip() for s in args.sets.split(",") if s.strip()]
    unknown = [s for s in args.sets if s not in SETS]
    if unknown:
        p.error(f"unknown sets: {unknown}")
    if args.endpoint and not args.model:
        p.error("--endpoint needs --model")
    if args.rejudge and not args.rescore:
        p.error("--rejudge needs --rescore")
    if args.endpoint and args.entry:
        p.error("--endpoint and --entry can't be used together")
    return args


def eval_database_url() -> str:
    url = os.environ.get("EVAL_DATABASE_URL")
    if not url:
        test = os.environ.get("TEST_DATABASE_URL") or dotenv_values(BACKEND / ".env.test").get(
            "TEST_DATABASE_URL"
        )
        if not test:
            sys.exit("Set EVAL_DATABASE_URL to a local Postgres database the evals may write to.")
        # Its own database: the test suite wipes the test one when it starts.
        parts = urlsplit(test)
        url = urlunsplit(parts._replace(path=parts.path.rstrip("/") + "_evals"))
    if "neon.tech" in url:
        sys.exit("The evals add and delete users: use a local database, not Neon.")
    return url


async def ensure_database(url: str) -> None:
    import asyncpg  # noqa: PLC0415

    parts = urlsplit(url.replace("+asyncpg", ""))
    name = parts.path.lstrip("/")
    if not re.fullmatch(r"\w+", name):
        sys.exit(f"Unexpected database name {name!r}")
    conn = await asyncpg.connect(urlunsplit(parts._replace(path="/postgres", query="")))
    try:
        if not await conn.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", name):
            await conn.execute(f'CREATE DATABASE "{name}"')
    finally:
        await conn.close()


def main() -> None:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")  # Malay and Tamil replies on a Windows console
    args = parse_args()
    url = eval_database_url()
    # The environment beats backend/.env, which points at Neon.
    os.environ["DATABASE_URL"] = url
    os.environ["DATABASE_URL_DIRECT"] = url
    os.environ.setdefault("DATABASE_SSL", "false")
    os.environ.setdefault("JWT_SECRET", secrets.token_urlsafe(32))
    os.environ["OPIK_ENABLED"] = "false"
    if not args.rescore:
        asyncio.run(ensure_database(url))
        migrated = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=BACKEND,
            capture_output=True,
            text=True,
            env=os.environ.copy(),
            check=False,
        )
        if migrated.returncode != 0:
            sys.exit(f"alembic upgrade head failed:\n{migrated.stderr}")

    from evals import runner  # noqa: PLC0415  (after the environment is set)

    asyncio.run(runner.main(args))


if __name__ == "__main__":
    main()

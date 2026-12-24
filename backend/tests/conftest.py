"""Test setup: every test runs against a disposable database, never Neon.

TEST_DATABASE_URL must point at a database the suite may wipe: the session
starts by migrating it down to nothing and back up to head. Locally that's a
throwaway Postgres (see .env.example); in CI it's the Postgres service
container. It's copied into DATABASE_URL / DATABASE_URL_DIRECT before the app
is imported, and real environment variables beat backend/.env in
pydantic-settings, so the app itself runs against the test database too.
"""

import os
import secrets
import subprocess
import sys
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from dotenv import dotenv_values

BACKEND_DIR = Path(__file__).resolve().parent.parent

for _key, _value in dotenv_values(BACKEND_DIR / ".env.test").items():
    if _value is not None:
        os.environ.setdefault(_key, _value)

_TEST_DB_URL = os.environ.get("TEST_DATABASE_URL")
if not _TEST_DB_URL:
    sys.exit(
        "TEST_DATABASE_URL is not set. Point it at a disposable Postgres database "
        "(see backend/.env.example); the test suite wipes it."
    )
if "neon.tech" in _TEST_DB_URL:
    sys.exit("TEST_DATABASE_URL points at Neon. Tests wipe their database; use a local one.")

os.environ["DATABASE_URL"] = _TEST_DB_URL
os.environ["DATABASE_URL_DIRECT"] = _TEST_DB_URL
os.environ.setdefault("DATABASE_SSL", "false")
# A fresh signing key per run; tests never need a real one.
os.environ.setdefault("JWT_SECRET", secrets.token_urlsafe(32))
# backend/.env holds real provider keys. Tests must never call a provider or
# Opik: blank them here (the environment beats .env), and tests that need a
# provider set a fake key and a fake transport (tests/ai_fakes.py).
# The same for the web push keys: tests/test_push.py makes its own pair.
# And for SMTP: with it set, signups would send real mail and the community
# would demand confirmed emails; tests/test_email_links.py fakes the server.
for _key in (
    "GROQ_API_KEY",
    "GOOGLE_API_KEY",
    "SEALION_API_KEY",
    "OPIK_API_KEY",
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "VAPID_SUBJECT",
    "CRON_SECRET",
    "SMTP_HOST",
    "SMTP_USERNAME",
    "SMTP_PASSWORD",
    "SMTP_FROM",
    "GOOGLE_HEALTH_CLIENT_SECRET",
):
    os.environ[_key] = ""
os.environ["OPIK_ENABLED"] = "false"

import json  # noqa: E402
import uuid  # noqa: E402

import httpx  # noqa: E402
from sqlalchemy import text  # noqa: E402
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine  # noqa: E402
from sqlalchemy.pool import NullPool  # noqa: E402

from app.core.config import settings  # noqa: E402
from main import app  # noqa: E402
from tests.ai_fakes import fake_ai  # noqa: E402, F401  (fixture for AI tests)
from tests.expo_fakes import expo  # noqa: E402, F401  (autouse: no test reaches Expo)
from tests.own_model_fakes import endpoint  # noqa: E402, F401  (own-model fixture)
from tests.push_fakes import service, vapid  # noqa: E402, F401  (push fixtures)


def run_alembic(*args: str) -> subprocess.CompletedProcess[str]:
    """Runs Alembic in its own process: env.py calls asyncio.run(), which
    can't nest inside pytest-asyncio's running loop."""
    return subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=BACKEND_DIR,
        capture_output=True,
        text=True,
        env=os.environ.copy(),
        check=False,
    )


@pytest.fixture(scope="session", autouse=True)
def migrated_database() -> None:
    for args in (("downgrade", "base"), ("upgrade", "head")):
        result = run_alembic(*args)
        if result.returncode != 0:
            pytest.fail(f"alembic {' '.join(args)} failed:\n{result.stderr}")


@pytest.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    eng = create_async_engine(
        settings.database_url, poolclass=NullPool, connect_args=settings.db_connect_args
    )
    yield eng
    await eng.dispose()


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.fixture(autouse=True)
def clear_community_stats() -> None:
    """The stats are cached for a minute; each test counts afresh."""
    from app.api.routers.community import clear_stats_cache

    clear_stats_cache()


@pytest.fixture(autouse=True)
async def clear_login_attempts(engine: AsyncEngine) -> None:
    """Every request in the suite comes from the same client IP, so leftover
    attempts from earlier tests would trip the per-IP login limit."""
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM login_attempts"))


def unique_email() -> str:
    return f"user-{uuid.uuid4().hex[:12]}@example.com"


async def signup(
    client: httpx.AsyncClient, email: str | None = None, password: str = "correct-horse"
) -> dict:
    """Signs a new user up and returns the session response body."""
    response = await client.post(
        "/api/v1/auth/signup", json={"email": email or unique_email(), "password": password}
    )
    assert response.status_code == 201, response.text
    return response.json()


def bearer(session: dict) -> dict[str, str]:
    return {"Authorization": f"Bearer {session['access_token']}"}


# The live catalogue (8 rows in the 2026-12-09 backup).
CATALOGUE = [
    ("First Step", "check_in", {"check_ins": 1}, 10),
    ("Goal Getter", "goals", {"completed_goals": 1}, 25),
    ("Goal Master", "goals", {"completed_goals": 5}, 100),
    ("Journal Journey", "journal", {"journal_entries": 1}, 10),
    ("Reflection Pro", "journal", {"journal_entries": 10}, 50),
    ("Century Club", "sobriety", {"days_sober": 100}, 500),
    ("Week Warrior", "streak", {"streak": 7}, 50),
    ("Month Master", "streak", {"streak": 30}, 200),
]


@pytest.fixture
async def catalogue(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM achievements"))
        for title, category, requirements, xp in CATALOGUE:
            await conn.execute(
                text(
                    "INSERT INTO achievements (title, description, icon, category, "
                    "requirements, xp_reward) VALUES (:t, :t, 'award', :c, "
                    "CAST(:r AS jsonb), :x)"
                ),
                {"t": title, "c": category, "r": json.dumps(requirements), "x": xp},
            )

"""App settings, read from environment variables or backend/.env (see .env.example).

`database_url` is Neon's pooled endpoint (PgBouncer, transaction mode), used by
the app. `database_url_direct` is the non-pooled endpoint, used only by
Alembic, because migrations need session-level locks the pooler can't keep.

Both URLs accept a connection string pasted straight from the Neon console
(`postgresql://...?sslmode=require&channel_binding=require`). asyncpg
understands neither the `postgresql://` scheme nor libpq's `sslmode` /
`channel_binding` parameters, so they're normalised here and SSL is passed
through connect_args instead (see app/db/session.py and `database_ssl`).
"""

from functools import lru_cache
from urllib.parse import urlsplit, urlunsplit

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_DROP_QUERY_PARAMS = {"sslmode", "channel_binding"}


def normalize_asyncpg_url(url: str) -> str:
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            url = "postgresql+asyncpg://" + url[len(prefix) :]
            break

    parts = urlsplit(url)
    if parts.query:
        kept = [
            kv
            for kv in parts.query.split("&")
            if kv and kv.split("=", 1)[0] not in _DROP_QUERY_PARAMS
        ]
        parts = parts._replace(query="&".join(kept))
    return urlunsplit(parts)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str
    database_url_direct: str
    # Neon requires TLS. Only a local Postgres (tests, CI) turns this off.
    database_ssl: bool = True

    # Comma-separated exact origins allowed to call the API.
    cors_origins: str = "http://localhost:8080"
    # Optional regex for origins that can't be listed (Vercel preview URLs).
    cors_origin_regex: str = ""

    # "production" hides /docs, /redoc and /openapi.json.
    environment: str = "development"

    # Auth (MIGRATION_PLAN.md §4). JWT_SECRET signs access tokens; changing it
    # signs everyone out within ACCESS_TOKEN_MINUTES (refresh tokens are
    # stored hashed and keep working).
    jwt_secret: str
    access_token_minutes: int = 15
    refresh_token_days: int = 30

    # Login throttling, counted in Postgres because serverless instances
    # share no memory: failed attempts per email, and all attempts per IP,
    # within the window.
    login_window_minutes: int = 15
    login_max_failures_per_email: int = 5
    login_max_attempts_per_ip: int = 20

    @field_validator("database_url", "database_url_direct")
    @classmethod
    def _normalize_db_url(cls, v: str) -> str:
        return normalize_asyncpg_url(v)

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def db_connect_args(self) -> dict[str, object]:
        return {"ssl": "require"} if self.database_ssl else {}


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()

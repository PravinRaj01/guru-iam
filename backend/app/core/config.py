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

    # AI providers (AI_PLAN.md §5, §7). A blank key leaves that provider out of
    # every chain; a chain with no configured entry gives a 503.
    groq_api_key: str = ""
    google_api_key: str = ""
    sealion_api_key: str = ""

    # Model chains: comma-separated `provider:model` entries, tried in order.
    # Free models get retired without notice, so every name is a setting.
    ai_chain_router: str = "groq:openai/gpt-oss-20b,gemini:gemini-3.5-flash-lite"
    ai_chain_tools_en: str = (
        "groq:openai/gpt-oss-120b,groq:openai/gpt-oss-20b,gemini:gemini-3.5-flash-lite"
    )
    ai_chain_chat_en: str = "groq:openai/gpt-oss-20b,gemini:gemini-3.5-flash-lite"
    ai_chain_tools_regional: str = (
        "sealion:aisingapore/Qwen-SEA-LION-v4.5-27B-IT,groq:openai/gpt-oss-120b,"
        "gemini:gemini-3.5-flash-lite"
    )
    ai_chain_chat_regional: str = (
        "sealion:aisingapore/Qwen-SEA-LION-v4.5-27B-IT,sealion:aisingapore/Gemma-SEA-LION-v4-27B-IT,"
        "gemini:gemini-3.5-flash-lite"
    )
    ai_chain_content: str = "gemini:gemini-3.5-flash-lite,groq:openai/gpt-oss-20b"
    # Features that send journal text (sentiment, trigger detection) try Groq
    # first: it doesn't train on inputs, while Gemini's free tier may use
    # prompts to improve Google's products (AI_PLAN.md §9a). Gemini stays last
    # so the features still answer when Groq's free limits are spent.
    ai_chain_journal: str = (
        "groq:openai/gpt-oss-20b,groq:openai/gpt-oss-120b,gemini:gemini-3.5-flash-lite"
    )
    ai_chain_moderation: str = "groq:openai/gpt-oss-safeguard-20b,gemini:gemini-3.5-flash-lite"
    ai_transcribe_model: str = "whisper-large-v3-turbo"

    # Encrypts the API keys users give for their own model (AI_PLAN.md §6a).
    # Any long random string; blank turns the feature off. Changing it makes
    # the stored keys unreadable, and those users have to enter them again.
    ai_keys_secret: str = ""

    # Seconds one request may spend on model calls, inside Vercel's 60 s limit.
    ai_request_budget_seconds: float = 50.0
    # How long a live request may wait for a provider's per-minute budget
    # before moving down the chain.
    ai_max_budget_wait_seconds: float = 2.0
    # On a Malay or Tamil support turn (someone with a craving), SEA-LION gets
    # this many seconds; then the next model in the chain answers (#79).
    ai_sealion_support_seconds: float = 12.0

    # Opik tracing over REST (services/tracing.py). Off unless enabled and keyed.
    opik_enabled: bool = False
    opik_api_key: str = ""
    opik_workspace: str = ""
    opik_project_name: str = "guru"
    opik_url: str = "https://www.comet.com/opik/api"
    opik_flush_timeout: float = 3.0
    # Messages and replies are health data: they go to Opik only when this is on.
    opik_include_text: bool = False

    # Web push (services/push.py; MIGRATION_PLAN.md §8). The key pair comes from
    # scripts/generate_vapid_keys.py, base64url like the web-push npm package's:
    # the public key is the 65-byte point browsers subscribe with, the private
    # key the 32-byte secret. The subject tells push services who sends: the
    # site's https address. Push is off until all three are set.
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = ""
    # Phones (services/expo_push.py; MOBILE_PLAN.md B1) need nothing to send.
    # Once "enhanced push security" is on in the Expo project, every send must
    # carry this access token (Sensitive).
    expo_access_token: str = ""

    # Scheduled jobs (routers/cron.py): cron-job.org sends it as a bearer
    # token. The /cron routes answer 503 until it's set.
    cron_secret: str = ""

    # Wearables through the Google Health API (services/google_health.py;
    # MIGRATION_PLAN.md §8a). The OAuth client comes from the Google Cloud
    # console; the redirect URI is the frontend's /wearables page and must be
    # listed on that client. HEALTH_TOKEN_KEY encrypts the stored Google tokens:
    # any long random string. The /wearables/google routes answer 503 until all
    # four are set. Changing the key means every user connects again.
    google_health_client_id: str = ""
    google_health_client_secret: str = ""
    google_health_redirect_uri: str = ""
    health_token_key: str = ""

    # Sign in with Google (#168; services/google_signin.py). The client ID of
    # the "Web application" OAuth client the sign-in button uses; the frontend
    # gets the same value as VITE_GOOGLE_CLIENT_ID. No secret is needed: the
    # page sends Google's signed ID token and this checks its signature.
    # /auth/google answers 503 while it's empty.
    google_signin_client_id: str = ""

    # Email over SMTP (#145; services/mailer.py): confirmation links after
    # sign-up and password-reset links. Until SMTP_HOST and SMTP_FROM are set
    # nothing is sent and nobody is asked to confirm. SMTP_SECURITY is
    # "starttls" (port 587) or "ssl" (port 465). APP_URL is the site the
    # links open, without a trailing slash.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    smtp_security: str = "starttls"
    app_url: str = "http://localhost:8080"

    @property
    def email_configured(self) -> bool:
        return bool(self.smtp_host and self.smtp_from)

    @field_validator("opik_url", "opik_project_name", mode="before")
    @classmethod
    def _blank_opik_text_uses_default(cls, v: object, info) -> object:
        if isinstance(v, str) and not v.strip():
            return cls.model_fields[info.field_name].default
        return v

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

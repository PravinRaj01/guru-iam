# Migration plan: Supabase → FastAPI + Neon Postgres

This document specifies the backend that replaces Supabase for Guru (called iam-sober until #107), and the order to move to it in. Read it with:
- [`SUPABASE_MIGRATION_INVENTORY.md`](SUPABASE_MIGRATION_INVENTORY.md): what exists today and which files use it

The approach follows gg-portfolio's migration (`../Porfolio Groups/gg-portfolio/MIGRATION_PLAN.md`). The main difference: Guru has **many end users**, so auth, per-user ownership and data copying matter much more here.

Tracking: epic #1. Each part is an issue and its own PR (or several).

## §1 Decisions

| Topic | Decision | Why |
|---|---|---|
| Backend | FastAPI + SQLAlchemy 2 async (asyncpg) + Alembic + Pydantic v2 | same stack as gg-portfolio, so its code and lessons carry over |
| Database | Neon project `guru` (`winter-mud-52039458`), Postgres 18, AWS ap-southeast-1, branches `main` and `dev` | next to Vercel `sin1`; branches give safe rehearsals |
| Storage | none for now: the 14 public images move to `public/`. R2 (as in gg-portfolio) only if a user-upload feature returns | the live database has no user uploads (inventory §8) |
| Auth | backend-issued JWTs: 15 min access token + rotating 30-day refresh token | no extra service; full control over migrated users |
| Passwords | pwdlib `[Argon2Hasher(), BcryptHasher()]` | migrated Supabase bcrypt hashes verify, and are rehashed to argon2 on the next login. Users keep their passwords |
| Existing data | copy everything, including `auth.users`, with the same UUIDs | users keep their accounts and history |
| Hosting | frontend + API as two projects on the new Vercel account ("Pravin's Org v2"), with a switch kit outside the repo | the old account hit its Functions limit |
| Scheduled jobs | cron-job.org → `POST /api/v1/cron/*` with a `CRON_SECRET` header | Vercel Hobby crons run at most daily; the reminder job is hourly |
| Wearables | Google Health API with Google OAuth, replacing the shut-down Fitbit Web API (§8a) | Google's official successor; Fitbit data is only available through it now |
| Realtime | React Query polling + refetch on focus + invalidation after writes | no long-lived connections on serverless; near-live is enough here |
| AI chat response | stays a single JSON response, as today | the agent doesn't stream now; streaming can come later |
| Schema source | the downloaded Supabase backup, restored locally, then `pg_dump --schema-only`; not the migration files | the project is paused for good; about 10 core tables were made in the Lovable UI, and 5 migration files were never applied (inventory §10) |

## §2 Target layout

```
backend/
  main.py                     # FastAPI app, routers under /api/v1, /health
  pyproject.toml  alembic.ini  vercel.json  .env.example
  alembic/env.py              # async; uses DATABASE_URL_DIRECT
  alembic/versions/0001_baseline.py
  app/
    core/config.py            # pydantic-settings
    core/security.py          # pwdlib hashers, JWT encode/decode, refresh-token hashing
    db/base.py  db/session.py # from gg-portfolio: NullPool, statement_cache_size=0, ssl
    models/                   # one module per domain (users, recovery, goals, journal,
                              #   community, chat, ai, wearables, notifications)
    schemas/                  # Pydantic v2; field names = column names
    api/deps.py               # get_db, get_current_user, require_user, require_admin, require_cron
    api/routers/*.py
    services/
      llm_gateway.py          # Groq, Gemini, SEA-LION with fallback
      ai/*.py                 # one module per ported AI function; chat_agent/ for chat-with-ai
      push.py                 # web push: http_ece encryption, VAPID via PyJWT, async httpx
      google_health.py        # OAuth, token refresh, data fetch (§8a)
  scripts/
    copy_supabase_data.py     # auth.users + every table, FK order, row-count check
    create_admin.py
  tests/                      # pytest + httpx AsyncClient on a Neon test branch
```

## §3 Database

**Baseline from the real schema.** Restore the downloaded Supabase backup into a local Postgres 18 (see §9), then run `pg_dump --schema-only --no-owner --schema=public` against it. Write the SQLAlchemy models to match it, generate `0001_baseline` with autogenerate, then edit it by hand to add what autogenerate misses:
- the `app_role` enum
- the view `public_profiles`
- the SQL functions `has_role`, `count_online_members`, `update_online_status`, `cleanup_online_members`, `cleanup_old_notification_deliveries`, `handle_updated_at`
- the `updated_at` triggers on `profiles`, `journal_entries` and `fitbit_tokens`
- the `achievements` seed rows

`handle_new_user` and its trigger on `auth.users` are not carried over: `/auth/signup` inserts the profile itself (§4). There are no level or streak triggers in the live database; the browser computed them (inventory §3). Since #35, `POST /check-ins` works out the streak and XP and `PATCH /profiles/me` refuses those fields; the browser still raises the level from XP.

**Not carried over:**
- RLS policies: replaced by route checks (§5)
- `pg_cron` / `pg_net`: replaced by cron-job.org (§8)
- the realtime publication: replaced by polling
- Supabase's `storage` schema: the 14 public images become static files in `public/`

**New tables:**

```
users            id uuid PK (same ids as auth.users), email citext UNIQUE, password_hash text,
                 email_confirmed_at timestamptz, last_sign_in_at timestamptz,
                 created_at, updated_at, is_active bool default true
refresh_tokens   id uuid PK, user_id → users ON DELETE CASCADE, token_hash text UNIQUE,
                 expires_at, revoked_at, replaced_by uuid, created_at, user_agent text
```

Every FK that pointed at `auth.users(id)` now points at `users(id)`, with the same ON DELETE behaviour.

`fitbit_tokens` is replaced by `health_connections` (§8a) and is not copied.

**Connections (Neon):** the app uses the pooled host with `NullPool` and `statement_cache_size=0`. Alembic uses the direct host. Dates for "today" are computed explicitly (`now() AT TIME ZONE …`), because a session timezone doesn't survive the transaction pooler.

## §4 Auth

| Route | Behaviour |
|---|---|
| `POST /auth/signup` | creates `users` + `profiles` (`pseudonym` from the request or `'Anonymous'`, `sobriety_start_date = now()`, as the old trigger did) in one transaction; no `user_roles` row; returns tokens |
| `POST /auth/login` | the same 401 for an unknown email or a wrong password; on success, rehashes if needed, sets `last_sign_in_at`, returns tokens; rate-limited per IP and email |
| `POST /auth/refresh` | rotates the refresh token; reusing a revoked token revokes the whole chain |
| `POST /auth/logout` | revokes the refresh token |
| `GET /auth/me` | `{id, email, roles[]}`; replaces `check-admin-status` |

- Tokens: the access token is a HS256 JWT (`sub`, `exp`) kept in memory plus localStorage, matching today's `persistSession`. The refresh token is opaque; only its SHA-256 hash is stored.
- Frontend: `src/services/apiClient.ts` (from gg-portfolio) retries once after a refresh on 401. `AuthProvider` + `useAuth()` exposes `user`, `roles`, `signIn`, `signUp`, `signOut` and `loading`. A codemod-style pass replaces `supabase.auth.getUser()` (×68) with `useAuth().user`, or with `apiClient` in the cases where the call only fetched data.

## §5 Ownership rules (replacing 66 RLS policies)

- `require_user` gives `current_user`. Every list, read, update and delete on a user-owned table adds `WHERE user_id = :me` (or `id = :me` for `profiles`). A row owned by someone else returns **404**, so we don't reveal that it exists.
- Community reads are public to signed-in users through `public_profiles` columns only. A user can only edit or delete their own posts, comments and reactions; admins and moderators can moderate.
- `has_role` is still the source of truth for admin routes (`require_admin`).
- Tests: a two-user fixture is used in every router's test file.

## §6 Router map (`/api/v1`)

`U` = `require_user`, `A` = `require_admin`, `C` = `CRON_SECRET`, `P` = public.

| Area | Endpoints | Auth | Replaces |
|---|---|---|---|
| auth | see §4 | P/U | `supabase.auth.*`, check-admin-status |
| profile | `GET/PATCH /me/profile`, `POST /me/reset` (reset-user-data), `DELETE /me` | U | `profiles`, reset-user-data |
| check-ins | `GET/POST /check-ins`, `GET /check-ins/stats` | U | `check_ins` |
| relapses, triggers, reflections, motivations, coping-activities, supporters | `GET/POST/PATCH/DELETE /<resource>` | U | the same tables |
| goals | CRUD `/goals`, `POST /goals/{id}/complete` (completion + achievements + XP in one transaction) | U | `goals`, `goal_completions` |
| achievements | `GET /achievements`, `GET /me/achievements` | U | `achievements`, `user_achievements` |
| journal | CRUD `/journal` | U | `journal_entries` |
| biometrics | `GET/POST /biometrics` | U | `biometric_logs` |
| conversations | CRUD `/conversations`, `GET/POST /conversations/{id}/messages` | U | `conversations`, `chat_messages` |
| community | `GET /community` (paginated), `POST/PATCH/DELETE /community/{id}`, `…/comments`, `…/reactions`, `GET /community/stats`, `GET /community/online`, `POST /community/heartbeat` | U | `community_*`, `online_members`, check-ownership, moderate-content (run on the server before an insert) |
| ai | `POST /ai/{chat, journal-sentiment, mood-patterns, triggers, motivation, meditation, coping-strategies, recovery-goals, biometrics-analysis, transcribe, proactive-check}`, `GET /ai/activity` | U | the AI Edge Functions; AIObservability reads its own calls from `/ai/activity` |
| push | `GET /push/vapid-key` (P), `POST/DELETE /push/subscriptions` (U), `POST /push/test` (U) | P/U | get-vapid-key, send-push-notification (send-supporter-notification moves to #13, see §8) |
| wearables | `GET/DELETE /wearables/connection`, `POST /wearables/google/authorize`, `POST /wearables/google/callback`, `POST /wearables/sync` (§8a) | U (callback checks a signed `state`) | fitbit-auth |
| admin | `GET /admin/stats/{usage, ai, interventions, users}`, `GET /admin/errors/recent`, `GET /admin/interventions`, `GET /admin/push/users`, `POST /admin/push/test`, `GET /admin/ai/{health, analytics}` | A | admin pages, AdminPanel |
| cron | `POST /cron/{daily-reminder, weekly-report, milestone-alert, proactive-check, cleanup}` | C | the 4 pg_cron jobs + cleanup |

Response bodies keep the current column names, so `src/` components keep working when their hook switches over.

## §7 AI port

**The full design is in [`AI_PLAN.md`](AI_PLAN.md).** It replaces the details below where they differ: the Groq Llama models named here were retired, and the defaults are now gpt-oss on Groq, Qwen SEA-LION and Gemini 3.5 Flash Lite.

- `llm_gateway.py` extends gg-portfolio's `ai_gateway.py` to cover three providers: Groq, Gemini and SEA-LION. Cerebras (now needs a card) and Sarvam (paid credits only) are dropped; see the table below. Model names are env vars. Each call records provider, model, latency, tokens and errors to `ai_observability_logs`; Opik tracing is optional (`OPIK_ENABLED`). A missing key gives a clean 503 instead of a crash.
- Small functions are ported one to one, keeping the same prompts and output shapes. `transcribe-audio` takes multipart audio and calls Groq Whisper.
- `chat-with-ai` is ported on its own into `services/ai/chat_agent/`: intent router, language routing (SEA-LION for Malay and Tamil), the 26 tools as Python functions over the user's own data (always scoped to `current_user`), crisis escalation (988 resources), and conversation persistence. Budget: under 60 s per request on Vercel; tool loops are capped.
- `proactive-check` (on demand) and the scheduled version share one service.

| Call | Today | After the port |
|---|---|---|
| chat, English | Cerebras → Groq → Gemini | Groq (`llama-3.3-70b-versatile`, the same model Cerebras ran) → Gemini |
| chat, Malay | SEA-LION → Cerebras → Groq | SEA-LION → Groq → Gemini |
| chat, Tamil | Sarvam → SEA-LION → Cerebras → Groq | SEA-LION → Groq → Gemini |
| generate-motivation, proactive-check(-scheduled) | Gemini → Cerebras → static text | Gemini → Groq → static text |

Rows in `ai_observability_logs` keep their old `model_used` values (`cerebras-…`, `sarvam-…`); the admin AI pages must still show them.

## §8 Notifications and scheduled jobs

- `push.py` sends with a **new** VAPID key pair (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; `scripts/generate_vapid_keys.py` makes it). It encrypts with `http_ece` (RFC 8291 aes128gcm), signs the VAPID token with PyJWT and posts with async httpx. `pywebpush` was the plan; it uses `http_ece` underneath too, but brings `requests`, `aiohttp` and `py-vapid` with it. Sending with httpx keeps one HTTP client in the backend and lets tests use a fake transport, as the AI gateway's do. The backup has no push subscriptions, so nothing breaks. A 404 or 410 from a push service deletes that subscription.
- A subscription's endpoint must be https on a known push service (FCM, Mozilla, Apple, Windows), so nobody can make the server post to an internal address.
- On load, `usePushNotifications` drops a browser subscription made with another key (Supabase's) so the switch offers to turn push on again, and saves a current one again so the server has it.
- The Settings test button keeps "now" and "in 30 seconds". The server waits inside the request, so longer delays don't fit in Vercel's 60 s limit.
- Cron routes need `Authorization: Bearer <CRON_SECRET>` (`require_cron`, compared in constant time) and answer 503 while it's unset. They answer with counts only, because cron-job.org keeps response bodies in its job history.
- **Schedule, decided in #9.** The live jobs run every minute, because the send functions match the user's chosen time to the exact minute (inventory §6). Calling the API every minute would also wake the Neon database every minute, so it never suspends and uses up the free plan's compute hours. Instead, `/cron/notifications` (`services/scheduled_notifications.py`) runs every 15 minutes:
  - It sends anything whose chosen local time fell in the last 30 minutes, so a run that fails is made up by the next one.
  - `notification_deliveries.dedupe_key` (unique per user) stops a second send. The keys keep the old shapes (`daily_reminder:<local date>:<time>` and so on); the weekly one now uses the ISO week, where the old code counted weeks from Sunday. Nothing can repeat at cutover: the backup has no push subscriptions, so Supabase sends nothing.
  - Settings offers minutes in steps of 5, so a reminder arrives at most 10 minutes after the chosen time.
  - It only looks at users with a push subscription. The old functions wrote the delivery row first, which is why the backup has 6,590 rows and no subscriptions.
  - A send the push service didn't take (no answer, or any refusal but 404/410) gives its row back, so the next run tries once more; after that the window has passed.
  - Time zones come from `zoneinfo` with the `tzdata` package. "Checked in today" and milestone days use the user's own calendar, counted like the app's day counter. The old code mixed UTC and local dates.
  - The old weekly report scored every capitalised mood ("Great") as 3. It now uses `mood_score`. The progress charts have the same bug (#72).
- `/cron/proactive-check` (`services/ai/scheduled_check.py`) runs every 4 hours. For each user with a push subscription it runs the dashboard's check (AI_PLAN §8.1). When that finds enough risk, it opens a conversation titled "Recovery Coach Check-in" with the coach's message and pushes a link to it (`/ai-agent?conversation=<id>`), with the old titles.
  - No check-in when `proactive_enabled` is off, during quiet hours, while one from the last 3 days is unanswered, or within the frequency cooldown. Quiet hours now count the minutes: the old job read only the hour.
  - A user's own model writes their message. If their stored key can't be read they get the fixed message; the shared models are never used for them.
  - cron-job.org gives up on a request after 30 s. Model calls run 5 at a time, most serious first, and start only in the first 15 s of a run (none with under 5 s left); each takes at most 10 s. That leaves time to save and push. Anyone left gets the fixed message.
  - No database connection is held while the models write. Before saving, the cooldown is checked again under the per-user lock, so a check-in made from the dashboard meanwhile isn't doubled. One user's failure (a model error, an account deleted mid-run) doesn't stop the others.
  - A push that fails isn't retried: the check-in is saved, and the dashboard shows it.
  - As before, the notification shows the first 100 characters of the message.
- `/cron/cleanup` runs daily. It deletes delivery rows older than 30 days, presence rows a day old and login attempts a day old. It also deletes `refresh_tokens` a whole rotation chain at a time, once the chain's newest token expired more than 30 days ago (#73). Chains still being refreshed keep every row, so a stolen token coming back is still caught.
- cron-job.org jobs:

  | Job | Schedule (UTC) | Endpoint |
  |---|---|---|
  | daily reminder, weekly report, milestone alert | `*/15 * * * *` | `/cron/notifications` |
  | proactive check | `0 */4 * * *` | `/cron/proactive-check` |
  | cleanup | `30 3 * * *` | `/cron/cleanup` |

- The admin panel's test card uses `GET /admin/push/users` (pseudonym and whether push is on, never email) and `POST /admin/push/test`, which sends one fixed message to one subscribed user and logs which admin sent it. The old card called `send-push-notification` with any `userId`, and that function had no auth check, so anyone could push any text to any user. A broadcast route was in the router map; nothing asked for one, so it isn't built.
- `send-supporter-notification` isn't ported here. Supporters are email contacts, not app accounts, so a push can't reach them; nothing calls the function, and it had no auth check either. What the supporter feature should send is #13's question.
- **Discreet notifications, decided in #76: on by default.** Unless `notification_preferences.discreet_notifications` is `false`, every push says only "Reminder" / "You have something new in the app." on the lock screen. The link and data stay, so a tap opens the same page, where the full text is. `push.send` applies it and takes `discreet` as a required keyword argument, so every caller (the three scheduled kinds, the coach's check-in, both test buttons) passes the recipient's setting and a new kind can't leave it out. Settings → Notifications has the switch. The browser still names the app ("Guru") as the sender; web push can't change that.
- `public/sw-push.js` stays as it is. Notification payloads carry a `url` that the service worker opens (deep links, Part 11).

## §8a Wearables: Google Health API (Part 8, #10)

**Why.** The Fitbit Web API is shut down (inventory §5). Google's replacement is the Google Health API: Google OAuth 2.0 instead of Fitbit OAuth, and `https://health.googleapis.com/v4` instead of `api.fitbit.com`. Fitbit tokens can't be transferred, so every user connects again. The backup holds 1 Fitbit connection and 2 biometric rows, so almost nobody loses anything.

**Google Cloud setup** (done once, by the account owner; values go only into `backend/.env` and the Vercel env):
1. A Google Cloud project for Guru. Enable the **Google Health API** (`health.googleapis.com`).
2. OAuth consent screen: External; app name, support email, privacy policy URL, and the three scopes below.
3. OAuth client of type "Web application". Authorized redirect URIs: `http://localhost:8080/wearables` and the production `https://<frontend>/wearables`, plus the preview URL while testing.
4. Publishing status: Google caps a new, unverified OAuth client at **100 users**, in testing and in production. In **Testing**, only listed test users can connect and refresh tokens **expire after 7 days**, so users would have to reconnect every week. The plan is to **publish to production unverified**: users see Google's "unverified app" warning, but tokens last. Confirm this in the Cloud console during setup; if Google blocks it for these scopes, start in Testing with the active users added as test users. Before 100 users connect, apply for verification. Google requires a **third-party security review** to go above 100 users. That gets its own issue when usage gets close.

**Scopes** (read-only, nothing more):

| Scope | Data used |
|---|---|
| `https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly` | `daily-resting-heart-rate`, `daily-heart-rate-variability`, `daily-oxygen-saturation` |
| `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly` | `steps` |
| `https://www.googleapis.com/auth/googlehealth.sleep.readonly` | `sleep` |

Users can untick scopes on Google's consent screen. The callback records the scopes actually granted, and sync skips data it has no scope for. It does not fail the whole sync.

**Data mapping** (one sync = the user's current local day; timezone from `profiles.notification_preferences.timezone`, else UTC):

| `biometric_logs` column | Fitbit (old) | Google Health API (new) |
|---|---|---|
| `heart_rate` | resting heart rate, `activities/heart` | `GET users/me/dataTypes/daily-resting-heart-rate/dataPoints`, filter on `daily_resting_heart_rate.date` → `dailyRestingHeartRate.beatsPerMinute` |
| `hrv` | `hrv` → `dailyRmssd` | `daily-heart-rate-variability`, filter on `date` → `dailyHeartRateVariability.averageHeartRateVariabilityMilliseconds` (RMSSD), rounded |
| `steps` | `activities` summary | `POST steps/dataPoints:dailyRollUp`, `range` = that civil day, `windowSizeDays: 1` → `rollupDataPoints[].steps.countSum` |
| `sleep_hours` | `sleep` summary → `totalMinutesAsleep` | `GET sleep/dataPoints:reconcile`, filter on `sleep.interval.civil_end_time` → `sleep.summary.minutesAsleep`, summed over that day's sessions (naps included) |
| `blood_oxygen` | not fetched | `daily-oxygen-saturation`, filter on `date` → `dailyOxygenSaturation.averagePercentage` (new; the column already exists) |
| `source` | `fitbit` | `google_health` |

Checked against Google's REST reference (developers.google.com/health/reference/rest/v4) in #10 and pinned in `tests/test_google_health.py`:
- Filters allow only `>=` and `<`, so one day is `daily_resting_heart_rate.date >= "D" AND daily_resting_heart_rate.date < "D+1"`. An `=` filter returns 400.
- int64 values (`beatsPerMinute`, `countSum`, the sleep minutes) arrive as strings.
- Google dates daily SpO2 by the UTC day the night ended, which can be the day before the user's local date. The SpO2 query covers D-1 to D and takes the newest value.
- Reconciled sleep points carry `dataPointName`, not `name`.

Today every sync inserts a new row. The port updates the user's `google_health` row for that day if one exists, so syncing twice doesn't make duplicates. A day with no data writes nothing.

**Storage.** A new table replaces `fitbit_tokens`:

```
health_connections  user_id uuid PK → users ON DELETE CASCADE,
                    provider text default 'google_health',
                    health_user_id text,          -- from GET /v4/users/me/identity
                    refresh_token_enc text,       -- Fernet, key HEALTH_TOKEN_KEY
                    access_token_enc text, access_token_expires_at timestamptz,
                    granted_scopes text[], status text  -- 'active' | 'needs_reconnect'
                    connected_at, last_synced_at, updated_at
```

Tokens are encrypted at rest (`fitbit_tokens` stored them in plain text). They're stored as Fernet text, like the keys in `user_ai_models`. A token that no longer decrypts (the key changed) counts as `needs_reconnect`. `fitbit_tokens` is **not copied** in the data migration, because its token is dead. Connection state comes from this table, not from `profiles.privacy_settings.fitbit_connected`.

**Routes** (`/api/v1/wearables`, all `require_user`):

| Route | Behaviour |
|---|---|
| `GET /wearables/connection` | `{available, connected, status, granted_scopes, readings, connected_at, last_synced_at}`. `available` is false until the four env values are set; `readings` lists what the granted scopes allow |
| `POST /wearables/google/authorize` | returns the Google consent URL: `accounts.google.com/o/oauth2/v2/auth`, `access_type=offline`, `prompt=consent`, the scopes above, the fixed redirect URI from env, and a signed `state` (user id, nonce, 10-minute expiry). Today's function takes the redirect URL from the browser; the port doesn't |
| `POST /wearables/google/callback` `{code, state}` | checks that `state` is valid and belongs to the signed-in user; exchanges the code at `oauth2.googleapis.com/token`; calls `GET /v4/users/me/identity` for `healthUserId`. `ACCOUNT_NOT_LINKED` returns 409 with a clear message. Stores the encrypted tokens and granted scopes |
| `POST /wearables/sync` | refreshes the access token if it's expired; fetches the data above in parallel with httpx; writes `biometric_logs` and returns `{day, reading, skipped, last_synced_at}`. A 401 on a data call refreshes once and tries again. `invalid_grant` sets `needs_reconnect` and returns 409. `MISSING_OAUTH_SCOPE` (403) skips that data type. 429 or 5xx from Google returns 503 with retry advice |
| `DELETE /wearables/connection` | revokes the token at `oauth2.googleapis.com/revoke`, then deletes the row |

**Frontend** (`pages/WearableData.tsx`, with the `ux-laws` check): "Connect Google Health" replaces "Connect Fitbit", with one line saying Fitbit users reconnect through Google. Google redirects back to `/wearables?code&state`, and the page posts both to the callback route. The status comes from `GET /wearables/connection`. A `needs_reconnect` state shows a reconnect button.

**Limits.** Google allows 300 requests per minute per user. One sync makes at most 5 calls, and the sync button is disabled while a sync is running.

**Later, not in this part:**
- automatic daily sync from a cron job
- Google Health push subscriptions (webhooks, which need a Cloud admin scope and an endpoint verification handshake)
- the verification and security review above 100 users

**Env:** `GOOGLE_HEALTH_CLIENT_ID`, `GOOGLE_HEALTH_CLIENT_SECRET`, `GOOGLE_HEALTH_REDIRECT_URI`, `HEALTH_TOKEN_KEY`. These replace `FITBIT_CLIENT_ID` and `FITBIT_CLIENT_SECRET`.

**Tests** (Google faked with an httpx mock transport, `tests/test_google_health.py`):
- a `state` that is tampered with, expired, or belongs to another user → 400
- the code exchange stores encrypted tokens
- an expired access token is refreshed
- `invalid_grant` → `needs_reconnect`
- a missing scope gives a partial sync
- a second sync on the same day updates the row instead of adding one
- user B can't see or delete user A's connection

## §9 Data migration runbook (Part 9, #11)

**The Supabase project is paused and can't be resumed.** The only copy of the data is the backup Supabase lets you download, so there's no live source and no freeze window. The data is frozen as of that backup, and the live app is already down.

**Source database:** restore the downloaded backup into a local, throwaway Postgres 18 (portable binaries in `C:\Users\pravi\tools\postgresql-18`, not a Windows service).
- Supabase-only roles and extensions (`supabase_admin`, `pg_cron`, `pg_net`, `pgsodium`, `vault`, …) will fail to restore, and that's expected.
- What matters is that the `auth`, `public` and (metadata-only) `storage` schemas restore.
- The local database is the "Supabase" in every step below.

1. `pg_dump --schema-only` of the restored local DB, diffed against `alembic upgrade head --sql`; only the intended differences (§3) are allowed.
2. `alembic upgrade head` on the Neon `dev` branch.
3. `scripts/copy_supabase_data.py` (local restored DB → Neon):
   - `auth.users` → `users`: `id`, `email`, `encrypted_password` → `password_hash`, `email_confirmed_at`, `last_sign_in_at`, `created_at`. Users without a password are skipped and reported.
   - Then every public table in FK order, with `SET session_replication_role = replica`, so the `updated_at` triggers don't change the copied values.
   - Row counts are compared per table, and the script fails on any mismatch.
   - Built in #11. Neon refuses `session_replication_role`, so the script disables user triggers per table inside the load transaction instead; foreign keys stay enforced, and the load order comes from the target's foreign keys. Columns are the ones both sides share; `fitbit_tokens` is left out, and the tables new in this schema start empty.
   - Guards: it writes only when `--confirm-host` names the target's host. It stops if a target table already has rows, unless `--replace` empties the copied tables first (rehearsals only). `--dry-run` prints the plan and changes nothing. Output is table names and counts, never row contents.
   - Rehearsed into a local Postgres on 2026-12-20: 26 tables, 64 users with their bcrypt hashes, all counts matching (6,590 notification deliveries, 119 AI logs, 96 interventions, 64 profiles, 53 chat messages, …). The original `created_at`/`updated_at` values were kept, the one `backgrounds` URL was cleared, and the triggers were back on afterwards.
4. Files: already done in #7. The three images the app uses are in `public/` as WebP (`logos/logo.webp`, `illustrations/8.webp`, `illustrations/11.webp`); the other eleven are unused and not copied. `profiles.background_image_url` is set to NULL for the one profile that points at the missing `backgrounds` bucket.
5. Rehearse end to end against `dev` with the frontend pointed at a preview API. Log in as a real migrated user.
6. Cutover:
   - copy to Neon `main`
   - set `VITE_API_BASE_URL` on the frontend project
   - deploy both projects
   - point cron-job.org at production
   - add the production `/wearables` redirect URI to the Google OAuth client (§8a)
7. Delete the local restore and the backup (`../iam-sober-backup/`) once Neon `main` is verified. They hold users' personal data. The `supabase/` folder stays in git.

## §10 Frontend cutover order

1. `apiClient.ts` + `AuthProvider`; Auth, AdminLogin, `useAdminAuth`, route guards (#4)
2. Profile and settings, then recovery tables, goals and achievements, journal, supporters and biometrics, conversations (#5)
3. Community + polling (#6)
4. `StorageImage` and the sidebar logo read from `public/` (#7)
5. AI callers: Journal, AIInsightsCard, TriggerDetector, MotivationCard, GuidedMeditations, PersonalizedStrategies, AISuggestDialog, WearableData, useVoiceRecording, ProactiveIntervention, then AIAgent + ChatbotDrawer (#8)
6. `usePushNotifications`, TestNotificationButton, AdminPanel's test card (#9; the rest of AdminPanel is #27)
7. WearableData: Google Health connect and sync (#10)
8. Delete `src/integrations/supabase/` and `@supabase/supabase-js` (#11)

## §11 After the cutover

- **#12:** Lovable cleanup, Vitest + frontend CI, React 19 + react-router 7, Vite 7 + Tailwind 4
- **#13:** feature and page connectivity. Already known: `send-supporter-notification` has no caller, so the supporter feature saves data that nothing sends.
- **#14:** README and migration log

## §12 Verification

- `alembic upgrade head` on an empty Neon branch, and `alembic check` shows no drift.
- `pytest` is green:
  - CRUD per router
  - 401 without a token
  - 404 on another user's row
  - 403 for non-admins on `/admin/*`
  - 401 on `/cron/*` without the secret
  - a cron job run twice sends once
  - a bcrypt hash from Supabase verifies and is rehashed
- After the copy: row counts match per table, and a migrated user logs in with their old password.
- Frontend: `bun run lint`, `tsc --noEmit` and `bun run build` pass. After #11, `grep -ri supabase src/` returns nothing.
- Manual end-to-end on the preview deploy:
  - signup
  - check-in → streak on Dashboard
  - journal + sentiment
  - goal → achievement
  - a community post seen from a second account within about 15 s
  - AI chat with a tool call
  - voice note
  - push received
  - each cron job hit by hand
  - Google Health connect, sync and disconnect
  - admin panel
  - PWA install

# Migration plan: Supabase → FastAPI + Neon Postgres

This document specifies the backend that replaces Supabase for iam-sober, and the order to move to it in. Read it with:
- [`SUPABASE_MIGRATION_INVENTORY.md`](SUPABASE_MIGRATION_INVENTORY.md): what exists today and which files use it
- [`CLAUDE.md`](CLAUDE.md): operating rules

The approach follows gg-portfolio's migration (`../Porfolio Groups/gg-portfolio/MIGRATION_PLAN.md`). The main difference: iam-sober has **many end users**, so auth, per-user ownership and data copying matter much more here.

Tracking: epic #1. Each part is an issue and its own PR (or several).

## §1 Decisions

| Topic | Decision | Why |
|---|---|---|
| Backend | FastAPI + SQLAlchemy 2 async (asyncpg) + Alembic + Pydantic v2 | same stack as gg-portfolio, so its code and lessons carry over |
| Database | Neon project `iam-sober` (`winter-mud-52039458`), Postgres 18, AWS ap-southeast-1, branches `main` and `dev` | next to Vercel `sin1`; branches give safe rehearsals |
| Storage | none for now: the 14 public images move to `public/`. R2 (as in gg-portfolio) only if a user-upload feature returns | the live database has no user uploads (inventory §8) |
| Auth | backend-issued JWTs: 15 min access token + rotating 30-day refresh token | no extra service; full control over migrated users |
| Passwords | pwdlib `[Argon2Hasher(), BcryptHasher()]` | migrated Supabase bcrypt hashes verify, and are rehashed to argon2 on the next login. Users keep their passwords |
| Existing data | copy everything, including `auth.users`, with the same UUIDs | users keep their accounts and history |
| Hosting | frontend + API as two projects on the new Vercel account ("Pravin's Org v2"), with a switch kit outside the repo | the old account hit its Functions limit |
| Scheduled jobs | cron-job.org → `POST /api/v1/cron/*` with a `CRON_SECRET` header | Vercel Hobby crons run at most daily; the reminder job is hourly |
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
      push.py                 # pywebpush with a new VAPID key pair
      fitbit.py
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

`handle_new_user` and its trigger on `auth.users` are not carried over: `/auth/signup` inserts the profile itself (§4). There are no level or streak triggers in the live database; the browser computes them (inventory §3), and the port keeps that.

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
| ai | `POST /ai/{chat, journal-sentiment, mood-patterns, triggers, motivation, meditation, coping-strategies, recovery-goals, biometrics-analysis, transcribe, proactive-check}` | U | the AI Edge Functions |
| push | `GET /push/vapid-key` (P), `POST/DELETE /push/subscriptions` (U), `POST /push/test` (U), `POST /push/supporter` (U) | P/U | get-vapid-key, send-push-notification, send-supporter-notification |
| fitbit | `GET /fitbit/authorize`, `GET /fitbit/callback`, `POST /fitbit/sync`, `DELETE /fitbit` | U (callback checks a signed `state`) | fitbit-auth |
| admin | `GET /admin/{stats, users, ai-logs, errors, interventions}`, `POST /admin/push/broadcast` | A | admin pages, AdminPanel |
| cron | `POST /cron/{daily-reminder, weekly-report, milestone-alert, proactive-check, cleanup}` | C | the 4 pg_cron jobs + cleanup |

Response bodies keep the current column names, so `src/` components keep working when their hook switches over.

## §7 AI port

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

- `push.py` uses `pywebpush` with a **new** VAPID key pair (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`). The backup has no push subscriptions, so nothing breaks. A 404 or 410 from a push service deletes that subscription.
- Cron endpoints are idempotent: `notification_deliveries` records (user, kind, local date), so running a job twice sends nothing twice. Each one keeps the timezone logic of the function it replaces.
- **Schedule, decided in #9.** The live jobs run every minute, because the send functions match the user's chosen time to the exact minute (inventory §6). Calling the API every minute would also wake the Neon database every minute, so it never suspends and uses up the free plan's compute hours. Recommended instead: one `/cron/notifications` endpoint every 15 minutes that sends anything whose chosen time falls in the last 15 minutes, with `dedupe_key` stopping repeats. Reminders can then arrive up to 15 minutes after the chosen time.
- cron-job.org jobs (with the recommendation):

  | Job | Schedule (UTC) | Endpoint |
  |---|---|---|
  | daily reminder, weekly report, milestone alert | `*/15 * * * *` | `/cron/notifications` |
  | proactive check | `0 */4 * * *` | `/cron/proactive-check` |
  | cleanup | `30 3 * * *` | `/cron/cleanup` |

- `public/sw-push.js` stays as it is. Notification payloads carry a `url` that the service worker opens (deep links, Part 11).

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
4. Files: the 14 images from the storage download go into `public/illustrations/` and `public/logos/` (#7). `profiles.background_image_url` is set to NULL for the one profile that points at the missing `backgrounds` bucket.
5. Rehearse end to end against `dev` with the frontend pointed at a preview API. Log in as a real migrated user.
6. Cutover:
   - copy to Neon `main`
   - set `VITE_API_BASE_URL` on the frontend project
   - deploy both projects
   - point cron-job.org at production
   - add the new Fitbit redirect URI
7. Delete the local restore and the backup (`../iam-sober-backup/`) once Neon `main` is verified. They hold users' personal data. The `supabase/` folder stays in git.

## §10 Frontend cutover order

1. `apiClient.ts` + `AuthProvider`; Auth, AdminLogin, `useAdminAuth`, route guards (#4)
2. Profile and settings, then recovery tables, goals and achievements, journal, supporters and biometrics, conversations (#5)
3. Community + polling (#6)
4. `StorageImage` and the sidebar logo read from `public/` (#7)
5. AI callers: Journal, AIInsightsCard, TriggerDetector, MotivationCard, GuidedMeditations, PersonalizedStrategies, AISuggestDialog, WearableData, useVoiceRecording, ProactiveIntervention, then AIAgent + ChatbotDrawer (#8)
6. `usePushNotifications`, TestNotificationButton, AdminPanel push (#9)
7. WearableData Fitbit flow (#10)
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
  - Fitbit connect
  - admin panel
  - PWA install

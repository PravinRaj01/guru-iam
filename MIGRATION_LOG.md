# Migration log

Guru (then "I Am Sober") started as a Lovable-generated app whose whole backend was a Supabase project. Between 14 and 22 December 2026 it moved to its own FastAPI backend on Vercel with a Neon Postgres database. This file records what moved, what changed for members, and what was left behind. The design is in [`MIGRATION_PLAN.md`](MIGRATION_PLAN.md); the starting point is in [`SUPABASE_MIGRATION_INVENTORY.md`](SUPABASE_MIGRATION_INVENTORY.md). The work was tracked in epic [#1](https://github.com/PravinRaj01/guru-iam/issues/1).

## Contents

- [What moved where](#what-moved-where)
- [What changed for members](#what-changed-for-members)
- [The parts, in order](#the-parts-in-order)
- [The data copy](#the-data-copy)
- [Behaviour fixed on the way](#behaviour-fixed-on-the-way)
- [Still to do](#still-to-do)

## What moved where

| Supabase piece | Now | Why |
| --- | --- | --- |
| Postgres (25 tables, a view, 5 SQL functions) | Neon Postgres in AWS ap-southeast-1, managed with Alembic from a `0001_baseline` taken from `pg_dump` | Singapore, next to Vercel `sin1`; versioned migrations instead of tables made in a dashboard. |
| Auth (`auth.users`, sessions) | `users` and `refresh_tokens` tables, `/auth` routes, 15-minute JWTs and rotating 30-day refresh tokens | Same user ids, so every row kept its owner. |
| 66 row-level security policies | A filter on the signed-in user in every query, with tests that one member can't reach another's rows | FastAPI has no RLS; the checks moved into the routes. |
| 22 Edge Functions (all with `verify_jwt = false`) | FastAPI routes behind `require_user`, `require_admin` or `CRON_SECRET` | Closed the gap where any caller could reach the AI and notification functions. |
| `chat-with-ai` (one 81 KB function, five providers) | `POST /api/v1/ai/chat`: a safety layer, a router, language routing and a bounded tool loop | Groq, Gemini and SEA-LION with fallbacks; Cerebras and Sarvam were dropped. |
| pg_cron + pg_net (4 jobs, some every minute) | cron-job.org calling `/cron/notifications` every 15 minutes, `/cron/proactive-check` every 4 hours and `/cron/cleanup` daily | Vercel Hobby crons run at most daily, and a run every minute would keep Neon awake all day. |
| Realtime (5 subscriptions) | React Query polling, refetch on focus and invalidation after writes | Serverless functions can't hold open connections. |
| Storage (`backgrounds`, `logos`) | Static files in `public/`, and built-in backgrounds instead of uploads | The live database had no user uploads worth keeping. |
| Fitbit Web API | Google Health API, with tokens encrypted at rest | The Fitbit Web API was shut down; Google's API is its successor. |
| Supabase web push sender | `app/services/push.py` with a new VAPID key pair and `http_ece` encryption | Standard Web Push from Python, no extra service. |

## What changed for members

- **Passwords kept.** The bcrypt hashes were copied, still verify, and are rehashed to argon2 at the next sign-in.
- **All data kept.** Check-ins, journals, goals, achievements, conversations and community posts were copied with their original dates.
- **Push turned on again once.** The new VAPID keys can't use subscriptions made with Supabase's, so the app drops the old subscription and offers the switch again.
- **Fitbit reconnected once,** through "Connect Google Health" on the Wearables page.
- **New address and name.** The app became Guru at `guru-iam.vercel.app`. The old `i-am-sober.vercel.app` redirects there until the old addresses are removed ([#111](https://github.com/PravinRaj01/guru-iam/issues/111)).
- **Backgrounds.** Uploaded backgrounds were replaced by a set of built-in ones; the one profile that pointed at an upload was reset.
- **Sign-up starts straight away.** The new sign-up signs the member in without a confirmation email; confirmation and password reset by email are still to come ([#145](https://github.com/PravinRaj01/guru-iam/issues/145)).

After the move, the app also gained Google sign-in, a redesign (epic [#134](https://github.com/PravinRaj01/guru-iam/issues/134)), a notification bell, and push notifications in Malay and Tamil.

## The parts, in order

| Part | Issue | Closed | What it did |
| --- | --- | --- | --- |
| 0 | [#2](https://github.com/PravinRaj01/guru-iam/issues/2) | 2026-12-15 | Inventory, plan and `CLAUDE.md` |
| 1 | [#3](https://github.com/PravinRaj01/guru-iam/issues/3) | 2026-12-15 | FastAPI skeleton, Neon project and the baseline schema |
| 2 | [#4](https://github.com/PravinRaj01/guru-iam/issues/4) | 2026-12-15 | Backend auth and the frontend's switch to it |
| 3 | [#5](https://github.com/PravinRaj01/guru-iam/issues/5) | 2026-12-16 | User-data routes, hook by hook |
| 4 | [#6](https://github.com/PravinRaj01/guru-iam/issues/6) | 2026-12-16 | Community routes; Realtime replaced by polling |
| 5 | [#7](https://github.com/PravinRaj01/guru-iam/issues/7) | 2026-12-16 | Stored images served from `public/` |
| 6 | [#8](https://github.com/PravinRaj01/guru-iam/issues/8) | 2026-12-19 | AI features and the coach ported, with evals |
| 7 | [#9](https://github.com/PravinRaj01/guru-iam/issues/9) | 2026-12-20 | Web push and the scheduled jobs |
| 8 | [#10](https://github.com/PravinRaj01/guru-iam/issues/10) | 2026-12-20 | Wearables through the Google Health API |
| 9 | [#11](https://github.com/PravinRaj01/guru-iam/issues/11) | 2026-12-22 | Data copy, production cutover, Supabase removed from `src/` |
| 10 | [#12](https://github.com/PravinRaj01/guru-iam/issues/12) | 2026-12-22 | Lovable cleanup, React 19, Router 7, Vite 7, Tailwind 4, CI |
| 11 | [#13](https://github.com/PravinRaj01/guru-iam/issues/13) | 2026-12-22 | Features and pages connected: data flow, navigation, loading and error states |
| 12 | [#14](https://github.com/PravinRaj01/guru-iam/issues/14) | | This log and the README |

The app stayed usable after every part: hooks moved to the new API one at a time, keeping their return shapes, and Supabase was only removed once nothing under `src/` used it.

## The data copy

`backend/scripts/copy_supabase_data.py` read a restore of the Supabase backup and wrote to Neon:

- `auth.users` became `users`, keeping the id, email, password hash, confirmation time, last sign-in and creation time.
- The public tables followed in foreign-key order. Neon refuses `session_replication_role`, so the script switched user triggers off per table inside the load transaction; foreign keys stayed enforced.
- Row counts were compared table by table. The rehearsal on 2026-12-20 copied 26 tables and 64 users, with every count matching.
- `fitbit_tokens` wasn't copied; `health_connections` replaced it.
- The local restore and backup hold members' personal data and are to be deleted once production is verified.

## Behaviour fixed on the way

- The scheduled reminders used to write a delivery row for every member, reminder on or not (6,590 rows with no subscriptions behind them); now only members with a reminder on are looked at.
- "Already checked in today" and milestone days now use the member's own calendar; the old code compared a UTC date with a local one.
- The weekly report scored moods case by case, so every week used to read as "balanced".
- Notification and AI routes now need a signed-in member, an admin or the cron secret.
- Wearable tokens, stored in plain text before, are encrypted.

## Still to do

- Remove the old `i-am-sober` addresses and pause the Supabase project, not before 2027-01-05 ([#111](https://github.com/PravinRaj01/guru-iam/issues/111)).
- Email confirmation and password reset ([#145](https://github.com/PravinRaj01/guru-iam/issues/145)).

`supabase/migrations/` and `supabase/functions/` stay in the repository as a record of the old backend.

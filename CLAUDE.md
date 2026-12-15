# CLAUDE.md

## Project overview

iam-sober is an addiction-recovery PWA: daily check-ins, journal, goals, coping tools, achievements, a community feed, wearable data (Fitbit and other devices through the Google Health API), push notifications and a multi-provider AI agent.

- **Frontend:** React 18 + TypeScript + Vite, Tailwind + shadcn/ui, React Query, `vite-plugin-pwa`. Run with `bun run dev`.
- **Backend today:** Supabase project `jivpbjhroujuoatdqtpx`. It handles Postgres, Auth, Storage, Realtime, 22 Deno Edge Functions and pg_cron.
- **Backend target:** FastAPI (Python, async) on Vercel `sin1` and Neon Postgres (AWS ap-southeast-1). Static images move to `public/`; Cloudflare R2 only if user uploads return. The migration is tracked in epic #1 (Parts 0–12, issues #2–#14).

Read these before changing data access:
- [`SUPABASE_MIGRATION_INVENTORY.md`](SUPABASE_MIGRATION_INVENTORY.md): what Supabase does today and which files depend on each piece
- [`MIGRATION_PLAN.md`](MIGRATION_PLAN.md): target layout, auth design, router map, cutover order and verification

gg-portfolio (`../Porfolio Groups/gg-portfolio`) went through the same migration. Copy its backend patterns (`backend/app/db`, `core/security.py`, `services/ai_gateway.py`, `scripts/copy_supabase_data.py`) and adapt them. Don't import from it.

## Layout

| Path | Role |
|---|---|
| `src/pages/`, `src/components/` | screens and UI; admin screens under `src/pages/admin/` |
| `src/contexts/` | `ChatHeadContext`, `LanguageContext` and other app-wide state |
| `src/hooks/` | data and device hooks (`usePushNotifications`, `useAdminAuth`, `useVoiceRecording`, `useLevelUp`, …) |
| `src/integrations/supabase/` | generated client + `types.ts`; removed at the end of Part 9 |
| `supabase/migrations/` | schema history. **Incomplete:** about 10 core tables were created in the Lovable UI and have no DDL here. The real schema comes from `pg_dump`. |
| `supabase/functions/` | the 22 Edge Functions being ported; `_shared/web-push.ts` is the VAPID sender |
| `public/sw-push.js` | push service worker, imported by the PWA worker |
| `backend/` | FastAPI app (created in Part 1) |

## Operating rules

1. **Plan before architectural changes.** Anything that changes data flow, auth, backend contracts or storage gets planned first: the problem, the options, and the choice.
2. **Never overwrite blindly.** Read a file and its callers before editing it. Prefer targeted edits to rewrites.
3. **Explicit async.** In Python, `async def` handlers await every DB, storage and HTTP call. They `await db.commit()` inside the handler (not in dependency teardown), map `IntegrityError` to 409, and never lazy-load relationships. In React, keep explicit loading and error states.
4. **RLS becomes route-level checks.** Supabase RLS (66 policies) protected every user's rows. In FastAPI, every user-owned query filters on `current_user.id`. Every router has a test showing that user A can't read or change user B's rows.
5. **Every AI or notification endpoint needs auth.** Today all 22 Edge Functions run with `verify_jwt = false`. Ported routes use `require_user`, `require_admin`, or a `CRON_SECRET` header for scheduled jobs.
6. **Cut over hook by hook.** Keep return shapes so components don't change, and keep the app runnable at every step. Remove Supabase only once nothing under `src/` uses it.
7. **Keep history.** `supabase/migrations/` and `supabase/functions/` stay on disk as reference after the cutover.
8. **No secret values in git, issues or PRs.** Variable names only. Real values live in `backend/.env` (gitignored) and the Vercel switch kit outside the repo.

## Workflow

The global Git SOP applies: one issue per part, a branch `<type>/<issue#>-<slug>`, small commits with `Refs #N`, PRs that close the issue, and the user merges. Any screen change follows the `ux-laws` skill and gets checked in light, dark and phone width.

## Commands

```bash
bun run dev                     # frontend (Vite, port 8080)
bun run lint
bun run build

# backend (from Part 1)
cd backend
uvicorn main:app --reload       # http://localhost:8000, docs at /docs
alembic upgrade head            # uses the direct (non-pooler) Neon URL
pytest
```

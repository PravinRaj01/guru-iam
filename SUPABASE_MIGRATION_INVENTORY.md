# Supabase migration inventory

What Supabase project `jivpbjhroujuoatdqtpx` does for iam-sober (now Guru) today, and which files depend on each piece. It's the checklist for [`MIGRATION_PLAN.md`](MIGRATION_PLAN.md): a piece is done when nothing listed here still talks to Supabase.

Captured 2026-12-14 from `src/`, `supabase/migrations/` (39 files), `supabase/functions/` (22 functions) and `src/integrations/supabase/types.ts`, then **checked against the live database**: the Supabase backup of 2026-12-09, restored into a local Postgres 18. Where the migration files and the live database disagree, this document follows the live database (see §10).

## 1. Summary

| Piece | Count | Replaced by | Issue |
|---|---|---|---|
| Tables | 26 (incl. `online_members`) | Neon Postgres, Alembic baseline | #3 |
| Views | 1 (`public_profiles`) | same view in Neon | #3 |
| SQL functions | 7 (see §3) | kept as SQL in the baseline, or ported to Python | #3 |
| Triggers | signup trigger on `auth.users` + 3 `updated_at` triggers | `updated_at` kept; signup moves into `/auth/signup` | #3, #4 |
| Enum | `app_role` (`admin`, `moderator`, `user`) | same enum | #3 |
| RLS policies | 66 | route-level ownership checks | #4–#6 |
| Auth | email + password for every user | FastAPI JWT (access + refresh) | #4 |
| Edge Functions | 22 | FastAPI routes | #6–#10 |
| Cron jobs | 4 (pg_cron + pg_net) | cron-job.org → `/cron/*` | #9 |
| Realtime | 5 subscriptions, 3 tables in the publication | React Query polling | #6 |
| Storage buckets | 2 public (`illustrations`, `logos`), 14 files, no user uploads | static files in `public/` | #7 |
| Frontend files importing Supabase | 57 | `apiClient` + `useAuth` | #4–#11 |

## 2. Tables and their frontend users

**Not on disk.** These tables have no `CREATE TABLE` in `supabase/migrations/`, because they were made in the Lovable UI: `profiles`, `check_ins`, `goals`, `journal_entries`, `relapses`, `triggers`, `reflections`, `motivations`, `coping_activities`, `supporters`. Their real shape (types, defaults, constraints, indexes) has to come from `pg_dump`.

| Table | Owner column | Frontend files (`src/…`) | Edge Functions that use it |
|---|---|---|---|
| `profiles` | `id` = user id | ActivityFeed, community/CommunityStats, community/CommunityStatsDialog, MotivationCard, OnboardingWizard, SobrietyCounter, contexts/ChatHeadContext, contexts/LanguageContext, hooks/useLevelUp, pages/Achievements, admin/UserStats, AdminPanel, AIObservability, CheckIn, Community, Dashboard, Goals, Journal, Settings, WearableData | most of them |
| `check_ins` | `user_id` | ActivityFeed, BiometricTrendsChart, progress/ProgressCharts, admin/UserStats, AdminPanel, CheckIn, Dashboard, Progress, Settings | analyze-biometrics, chat-with-ai, detect-mood-patterns, proactive-check(-scheduled), send-weekly-report, suggest-recovery-goals |
| `goals` | `user_id` | ActivityFeed, goals/AISuggestDialog, progress/ProgressCharts, admin/UserStats, AdminPanel, Dashboard, Goals, Progress, Settings | chat-with-ai, suggest-recovery-goals |
| `goal_completions` | `user_id` | Goals, Settings | chat-with-ai |
| `journal_entries` | `user_id` | ActivityFeed, progress/ProgressCharts, AdminPanel, Journal, Progress, Settings | analyze-journal-sentiment, chat-with-ai, proactive-check(-scheduled), send-weekly-report |
| `relapses` | `user_id` | ActivityFeed, SobrietyCounter, Progress, Settings | chat-with-ai, proactive-check-scheduled |
| `triggers` | `user_id` | Settings | chat-with-ai |
| `reflections` | `user_id` | Settings | — |
| `motivations` | `user_id` | Settings | — |
| `coping_activities` | `user_id` | AIObservability, Settings | chat-with-ai |
| `supporters` | `user_id` | Settings | — |
| `achievements` | catalogue (seeded) | achievements/AchievementsGrid, CheckIn | — |
| `user_achievements` | `user_id` | achievements/AchievementsGrid, admin/UserStats, CheckIn, Settings | send-weekly-report |
| `biometric_logs` | `user_id` | BiometricTrendsChart, HealthStatusCard, Settings, WearableData | analyze-biometrics, chat-with-ai, fitbit-auth, proactive-check(-scheduled) |
| `fitbit_tokens` | `user_id` | — | fitbit-auth |
| `conversations` | `user_id` | chatbot/ChatbotDrawer, chatbot/ChatbotFullView, AIAgent, Settings | proactive-check-scheduled |
| `chat_messages` | `user_id` | chatbot/ChatbotDrawer, AIAgent, AIObservability, Settings | proactive-check(-scheduled) |
| `ai_interventions` | `user_id` | ProactiveIntervention, admin/Interventions, AIObservability, Settings | chat-with-ai, proactive-check(-scheduled) |
| `ai_observability_logs` | `user_id` | admin/AIAnalytics, admin/ErrorLogs, admin/Interventions, AdminPanel, AIObservability, Settings | analyze-biometrics, chat-with-ai, proactive-check(-scheduled) |
| `community_interactions` | `user_id` | ActivityFeed, community/* (CommunityStats, CommunityStatsDialog, EditMilestoneDialog, MilestoneCard, RecentCommunityCard, ShareMilestoneDialog), CommunityMilestone, Community, Settings, utils/shareMilestone | check-ownership |
| `community_comments` | `user_id` | community/CommentsDialog, community/CommunityStatsDialog, community/MilestoneCard, Community, Settings | check-ownership |
| `community_reactions` | `user_id` | community/CommunityStats, community/CommunityStatsDialog, community/MilestoneCard, Community, Settings | — |
| `push_subscriptions` | `user_id` | hooks/usePushNotifications, AdminPanel, Settings | all send-* functions, proactive-check-scheduled |
| `notification_deliveries` | `user_id` | — | send-daily-reminder, send-milestone-alert, send-weekly-report |
| `user_roles` | `user_id` | (through check-admin-status) | check-admin-status via `has_role` |

Also `online_members`: a table (not a view), read in Settings and written through `update_online_status`.

View: `public_profiles`, the safe public subset of `profiles`, used by the community.

Foreign keys to `auth.users(id) ON DELETE CASCADE` appear in several migrations. In Neon they point at the new `users` table instead.

**Row counts in the backup:** 64 users (all with bcrypt passwords, 53 with a confirmed email), 64 profiles, 1 admin in `user_roles`, 21 check-ins, 6 journal entries, 8 goals, 14 relapses, 12 conversations, 53 chat messages, 96 AI interventions, 119 AI log rows, 4 community posts, 1 Fitbit token, **0 push subscriptions**, 6,590 notification deliveries. `coping_activities`, `motivations`, `reflections`, `supporters`, `triggers` and `user_achievements` are empty.

## 3. SQL functions and triggers

| Object | What it does | Plan |
|---|---|---|
| `has_role(user_id, role)` | role check used by RLS and check-admin-status | keep as SQL; `/auth/me` returns roles |
| `count_online_members()` | RPC, called from the frontend | keep as SQL, call from Python |
| `update_online_status()` | heartbeat upsert into `online_members` | keep as SQL, call from the heartbeat route |
| `cleanup_online_members()`, `cleanup_old_notification_deliveries()` | housekeeping | call from `/cron/cleanup` |
| `handle_updated_at` + triggers `set_updated_at` on `profiles` and `journal_entries`, `update_fitbit_tokens_updated_at` on `fitbit_tokens` | `updated_at` | keep |
| `handle_new_user` + trigger `on_auth_user_created` (AFTER INSERT ON `auth.users`) | inserts `profiles (id, pseudonym = raw_user_meta_data.pseudonym or 'Anonymous', sobriety_start_date = now())`. It does **not** add a `user_roles` row | `/auth/signup` does the same insert in its own transaction; no trigger on `users` |

**Not in the live database**, although `20251003144500_add_gamification.sql` defines them: `calculate_level`, `update_user_level`, `update_streak` and their triggers. That migration was never applied. XP, level and streaks are computed in the browser (`pages/CheckIn.tsx` writes `xp`, `current_streak`, … to `profiles`) and reset by `reset-user-data`. The port keeps that behaviour; moving it to the server is a #13 item.

## 4. Auth

- Client: `src/integrations/supabase/client.ts` with `persistSession` in localStorage.
- Calls: `auth.getUser` ×68, `auth.getSession` ×14, `auth.signOut` ×11, `auth.signInWithPassword` ×2, `auth.onAuthStateChange` ×2, `auth.signUp` ×1. There is no OAuth and no password-reset flow.
- Screens: `pages/Auth.tsx`, `pages/AdminLogin.tsx`, `hooks/useAdminAuth.ts`, `layouts/AdminLayout.tsx`, `hooks/useSessionManager.ts`.
- Roles: `user_roles` + `has_role`, checked by the `check-admin-status` function.
- Migration: `auth.users.encrypted_password` holds bcrypt hashes, which are copied as they are. The backend verifies bcrypt and rehashes to argon2 on the next login.

## 5. Edge Functions

All 22 have `verify_jwt = false` in `supabase/config.toml`. The ones that call `auth.getUser` check the caller themselves; the rest are open to anyone who has the URL.

| Function | Called from (`src/…`) | Secrets (besides `SUPABASE_*`) | Checks the user? | Issue |
|---|---|---|---|---|
| chat-with-ai (81 KB, 26 tools, JSON response) | chatbot/ChatbotDrawer, AIAgent | GROQ, CEREBRAS, GOOGLE, SEALION, SARVAM | yes | #8 |
| analyze-biometrics | WearableData | GOOGLE | yes | #8 |
| analyze-journal-sentiment | Journal | GOOGLE | yes | #8 |
| detect-mood-patterns | AIInsightsCard | — | yes | #8 |
| detect-triggers | journal/TriggerDetector | GOOGLE | yes | #8 |
| generate-meditation | coping/GuidedMeditations | GOOGLE | **no** | #8 |
| generate-motivation | AIStatusIndicator, MotivationCard | CEREBRAS, GOOGLE | yes | #8 |
| suggest-coping-strategies | coping/PersonalizedStrategies | GOOGLE, GROQ | **no** | #8 |
| suggest-recovery-goals | goals/AISuggestDialog | GOOGLE, GROQ | yes | #8 |
| transcribe-audio | hooks/useVoiceRecording | GROQ | **no** | #8 |
| moderate-content | community/CommentsDialog, EditMilestoneDialog, ShareMilestoneDialog | GOOGLE | **no** | #6 |
| proactive-check | ProactiveIntervention | CEREBRAS, GOOGLE | yes | #8 |
| proactive-check-scheduled | cron | CEREBRAS, GOOGLE | cron | #9 |
| check-admin-status | hooks/useAdminAuth, layouts/AdminLayout, AdminLogin | — | yes | #4 |
| check-ownership | community/MilestoneCard | — | yes | #6 |
| reset-user-data | Settings | — | yes | #5 |
| fitbit-auth | WearableData | FITBIT_CLIENT_ID, FITBIT_CLIENT_SECRET | yes | #10 (the Fitbit Web API is shut down, see below) |
| get-vapid-key | hooks/usePushNotifications | VAPID_PUBLIC_KEY | no (public key) | #9 |
| send-push-notification | TestNotificationButton, AdminPanel | VAPID_* (via `_shared/web-push.ts`) | **no** | #9 |
| send-supporter-notification | **nothing calls it** | VAPID_* | **no** | #13 (not ported in #9: supporters have no push subscription) |
| send-daily-reminder | cron | VAPID_* | cron | #9 |
| send-milestone-alert | cron | VAPID_* | cron | #9 |
| send-weekly-report | cron | VAPID_* | cron | #9 |

Secret names to collect for `backend/.env` (values are never committed): `GROQ_API_KEY`, `GOOGLE_API_KEY`, `SEALION_API_KEY`. `CEREBRAS_API_KEY` and `SARVAM_API_KEY` are not carried over: both providers now need payment, and the port drops them (plan §7). `FITBIT_CLIENT_ID` and `FITBIT_CLIENT_SECRET` are not carried over; the Google Health API replaces Fitbit and uses its own Google OAuth client (plan §8a). The Vault in the backup is encrypted with a key that isn't in the backup, so none of them can be recovered from it.

The VAPID keys don't need recovering: `push_subscriptions` is empty in the backup, so a new key pair breaks nothing.

**The Fitbit Web API was turned off on 2026-10-30.** Google ended support on 2026-09-30 and points developers to the Google Health API. `fitbit-auth` is the only writer of `biometric_logs`, so the wearable page, `analyze-biometrics`, the health cards and the biometric parts of chat and proactive checks have had no new data since then. #10 moves it to the Google Health API (plan §8a).

## 6. Scheduled jobs (pg_cron → pg_net → Edge Function)

| Job | Live schedule (UTC) | Migration file said |
|---|---|---|
| send-daily-reminder | `* * * * *` (every minute) | `0 * * * *` |
| send-weekly-report | `* * * * *` | `0 10 * * *` |
| send-milestone-alert | `* * * * *` | `0 6 * * *` |
| proactive-check-scheduled | `0 */4 * * *` | `0 */4 * * *` |

The live schedules come from `cron.job` in the backup; they were changed after the migrations ran. Every minute is needed today, because the three send functions compare the user's local time with their chosen time **to the exact minute**, and `notification_deliveries.dedupe_key` stops repeats.

The job definitions carry a bearer key in their headers. After the cutover, cron-job.org sends a `CRON_SECRET` header instead.

## 7. Realtime (`postgres_changes`)

| File | Channel | Tables / events |
|---|---|---|
| `pages/Community.tsx` | `community-realtime` | `community_interactions` INSERT, UPDATE, DELETE |
| `components/community/CommentsDialog.tsx` | `comments-<id>` | `community_comments` |
| `components/community/MilestoneCard.tsx` | `reactions-<id>`, `comments-count-<id>` | `community_reactions`, `community_comments` |
| `pages/Journal.tsx` | `journal-realtime` | `journal_entries` |
| `hooks/useAdminRealtime.ts` | `admin-realtime-<table>` | admin tables |

Publication: `community_interactions`, `community_comments`, `community_reactions`. Replacement: React Query polling while the page is visible, refetch on focus, and invalidation after the user's own writes.

## 8. Storage

| Bucket | Access | Used by | Plan |
|---|---|---|---|
| `illustrations` | public; 12 PNGs (`3.png` … `14.png`) | `components/StorageImage.tsx`, used by LevelUpDialog, Goals, Journal | `public/illustrations/`: only `8.png` and `11.png` are used; both copied as WebP (#7) |
| `logos` | public; `logo.png`, `logo with text.png` | `components/AppSidebar.tsx` (`getPublicUrl('logo.png')`, falls back to `list()`) | `public/logos/`: only `logo.png` is used; copied as WebP (#7) |

The files were downloaded with the backup and are kept outside the repo until #7 copies them into `public/`.

**`backgrounds` doesn't exist in the live database.** The migration that creates it was never applied, and nothing in `src/` uploads a background any more; `Dashboard.tsx` only reads `profiles.background_image_url`. One profile still points at a `backgrounds` object that doesn't exist, so the copy sets it to NULL. With no user uploads, the port needs no object storage; R2 comes back only if an upload feature does.

## 9. Other client-side Supabase coupling

- `functions/v1/<name>` URLs built by hand (with the anon key) in: chatbot/ChatbotDrawer, AIAgent (chat-with-ai), hooks/useAdminAuth, layouts/AdminLayout, AdminLogin (check-admin-status), WearableData (fitbit-auth, analyze-biometrics), ProactiveIntervention (proactive-check).
- The Supabase URL and anon key are hardcoded in `client.ts`. There are no `import.meta.env` variables yet; the frontend gets `VITE_API_BASE_URL`.
- The current deploy is `i-am-sober.vercel.app`, on the old Vercel account. There is no `vercel.json` in the repo. With the Supabase project paused, the live app can't load data until the cutover.

## 10. Migration files vs the live database

The live database records 35 applied migrations. Their versions differ from the file names by a few seconds, because Lovable writes them that way. Matching within 10 seconds, these 5 files on disk were **never applied**:

| File | What it would have done | Effect |
|---|---|---|
| `20251002154734_…` | `backgrounds` bucket and its policies | the bucket doesn't exist (§8) |
| `20251002174730_…` | `profiles.huggingface_token` column | the column doesn't exist; nothing reads it |
| `20251003133117_…` | `conversations` table, indexes | the table exists, made by another migration |
| `20251003144500_add_gamification.sql` | level and streak functions and triggers | they don't exist (§3) |
| `20251006160000_community_interactions.sql` | `community_interactions` | the table exists, made by another migration |

The baseline is the `pg_dump --schema-only` of the restored backup, not the migration files.

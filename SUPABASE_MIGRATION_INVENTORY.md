# Supabase migration inventory

What Supabase project `jivpbjhroujuoatdqtpx` does for iam-sober today, and which files depend on each piece. It's the checklist for [`MIGRATION_PLAN.md`](MIGRATION_PLAN.md): a piece is done when nothing listed here still talks to Supabase.

Captured 2026-12-14 from `src/`, `supabase/migrations/` (39 files), `supabase/functions/` (22 functions) and `src/integrations/supabase/types.ts`. The Supabase project is paused and can't be resumed, so Part 0 (#2) confirms this against the downloaded backup, restored into a local Postgres.

## 1. Summary

| Piece | Count | Replaced by | Issue |
|---|---|---|---|
| Tables | 25 | Neon Postgres, Alembic baseline | #3 |
| Views | 2 (`public_profiles`, `online_members`) | same views in Neon | #3 |
| SQL functions | 8 (see §3) | kept as SQL in the baseline, or ported to Python | #3 |
| Triggers | 3 known + `updated_at` triggers | kept in the baseline | #3 |
| Enum | `app_role` (`admin`, `moderator`, `user`) | same enum | #3 |
| RLS policies | 66 | route-level ownership checks | #4–#6 |
| Auth | email + password for every user | FastAPI JWT (access + refresh) | #4 |
| Edge Functions | 22 | FastAPI routes | #6–#10 |
| Cron jobs | 4 (pg_cron + pg_net) | cron-job.org → `/cron/*` | #9 |
| Realtime | 5 subscriptions, 3 tables in the publication | React Query polling | #6 |
| Storage buckets | 2 (`backgrounds`, `logos`) | Cloudflare R2 | #7 |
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

Views: `public_profiles` (the safe public subset of `profiles`, used by the community) and `online_members` (read in Settings; written through `update_online_status`).

Foreign keys to `auth.users(id) ON DELETE CASCADE` appear in several migrations. In Neon they point at the new `users` table instead.

## 3. SQL functions and triggers

| Object | What it does | Plan |
|---|---|---|
| `has_role(user_id, role)` | role check used by RLS and check-admin-status | keep as SQL; `/auth/me` returns roles |
| `count_online_members()` | RPC, called from the frontend | keep as SQL, call from Python |
| `update_online_status()` | heartbeat upsert into `online_members` | keep as SQL, call from the heartbeat route |
| `cleanup_online_members()`, `cleanup_old_notification_deliveries()` | housekeeping | call from `/cron/cleanup` |
| `calculate_level`, `update_user_level` + trigger `update_level_trigger` | XP → level on `profiles` | keep the trigger |
| `update_streak` + trigger `update_streak_trigger` (AFTER INSERT ON `check_ins`) | streak bookkeeping | keep the trigger |
| `handle_updated_at` + trigger on `fitbit_tokens` | `updated_at` | keep; add to every table with `updated_at` |
| **To confirm with pg_dump:** a profile-on-signup trigger on `auth.users` | Lovable projects usually create `profiles` rows this way | if it exists, `/auth/signup` creates the profile in the same transaction |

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
| fitbit-auth | WearableData | FITBIT_CLIENT_ID, FITBIT_CLIENT_SECRET | yes | #10 |
| get-vapid-key | hooks/usePushNotifications | VAPID_PUBLIC_KEY | no (public key) | #9 |
| send-push-notification | TestNotificationButton, AdminPanel | VAPID_* (via `_shared/web-push.ts`) | **no** | #9 |
| send-supporter-notification | **nothing calls it** | VAPID_* | **no** | #9 / #13 |
| send-daily-reminder | cron | VAPID_* | cron | #9 |
| send-milestone-alert | cron | VAPID_* | cron | #9 |
| send-weekly-report | cron | VAPID_* | cron | #9 |

Secret names to collect for `backend/.env` (values are never committed): `GROQ_API_KEY`, `CEREBRAS_API_KEY`, `GOOGLE_API_KEY`, `SEALION_API_KEY`, `SARVAM_API_KEY`, `FITBIT_CLIENT_ID`, `FITBIT_CLIENT_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Supabase won't show a secret's value once it's set. If `VAPID_PRIVATE_KEY` can't be found, we generate a new key pair and users turn notifications on again once.

## 6. Scheduled jobs (pg_cron → pg_net → Edge Function)

| Job | Schedule (UTC) | Target | Defined in |
|---|---|---|---|
| send-daily-reminder | `0 * * * *` (hourly; sends at each user's local reminder time) | send-daily-reminder | `20260115145208_…sql` |
| send-weekly-report | `0 10 * * *` (daily; the function checks each user's local day and time) | send-weekly-report | `20260115145208_…sql` |
| send-milestone-alert | `0 6 * * *` | send-milestone-alert | `20260208082443_…sql` |
| proactive-check-scheduled | `0 */4 * * *` | proactive-check-scheduled | `20260208082443_…sql` |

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
| `backgrounds` | private; 5 MB; png/jpeg/webp; per-user RLS | profile background images (`profiles.background_image_url`) | R2 private, presigned reads |
| `logos` | public; created in the UI | `components/AppSidebar.tsx` (`getPublicUrl('logo.png')`, falls back to `list()`) | R2 public, or a static file in `public/` |

## 9. Other client-side Supabase coupling

- `functions/v1/<name>` URLs built by hand (with the anon key) in: chatbot/ChatbotDrawer, AIAgent (chat-with-ai), hooks/useAdminAuth, layouts/AdminLayout, AdminLogin (check-admin-status), WearableData (fitbit-auth, analyze-biometrics), ProactiveIntervention (proactive-check).
- The Supabase URL and anon key are hardcoded in `client.ts`. There are no `import.meta.env` variables yet; the frontend gets `VITE_API_BASE_URL`.
- The current deploy is `i-am-sober.vercel.app`, on the old Vercel account. There is no `vercel.json` in the repo. With the Supabase project paused, the live app can't load data until the cutover.

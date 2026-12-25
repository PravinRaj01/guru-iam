<p align="center">
  <a href="https://guru-iam.vercel.app">
    <img src="public/pwa-512x512.png" alt="The Guru logo: a teal and blue butterfly around a white ring" width="160">
  </a>
</p>

<h1 align="center">guru.</h1>

**A recovery companion for people quitting alcohol, smoking, drugs, gambling, gaming, pornography or another habit: daily check-ins, a journal, goals, coping tools, a peer community and an AI coach that works in English, Malay and Tamil. On the web as an installable PWA, and as a native Android app.**

<p align="center">
  <a href="https://guru-iam.vercel.app"><strong>guru-iam.vercel.app</strong></a>
</p>

| | |
| --- | --- |
| **Web app** | [guru-iam.vercel.app](https://guru-iam.vercel.app) (installable as a PWA) |
| **Android app** | Expo (React Native), built on EAS; test builds only, not on Google Play yet |
| **API** | `https://guru-iam-api.vercel.app/api/v1` |
| **Frontend** | React 19, TypeScript, Vite 7, Tailwind 4, Bun |
| **Mobile** | Expo SDK 58, React Native 0.88, Expo Router |
| **Backend** | FastAPI (async), SQLAlchemy 2, Neon Postgres, Vercel |

Guru was called "I Am Sober" until December 2026. It started on Supabase and now runs on its own FastAPI backend; [`MIGRATION_LOG.md`](MIGRATION_LOG.md) records what moved and what changed for members.

---

## Contents

- [Features](#features)
- [Using the app](#using-the-app)
  - [On the web](#on-the-web)
  - [On Android](#on-android)
- [How it works](#how-it-works)
  - [Architecture](#architecture)
  - [Sign-in and sessions](#sign-in-and-sessions)
  - [The AI coach](#the-ai-coach)
  - [Reminders and check-ins from the coach](#reminders-and-check-ins-from-the-coach)
  - [AI observability](#ai-observability)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
  - [Frontend](#frontend)
  - [Mobile](#mobile)
  - [Backend](#backend)
  - [Environment variables](#environment-variables)
  - [Tests](#tests)
- [Deployment](#deployment)
- [Project structure](#project-structure)
- [Security and privacy](#security-and-privacy)
- [Limitations](#limitations)
- [Background and credits](#background-and-credits)
- [License](#license)

---

## Features

| Area | What it does |
| --- | --- |
| **Sober-days counter** | The day count is the centre of the home page, with the next milestone, a share button and an "I relapsed" button that resets the count everywhere. |
| **Help now** | A red Help button on the home page and in the coach opens the crisis lines (Befrienders KL, Talian HEAL, 999) with one tap, or a helpline in another country. |
| **Daily check-in** | Mood, urge intensity and a note. The home page's week strip shows which days have one. |
| **Journal** | Private entries with mood, plus AI sentiment and trigger analysis on request. |
| **Goals** | Personal goals with progress, AI-suggested goals, and an opt-in post to the community when one is finished. |
| **Coping tools** | Guided breathing, guided meditations read aloud by the device, and coping strategies; each finished exercise is logged. |
| **Progress** | Mood, urges, sleep, resting heart rate and steps over time. |
| **Achievements** | XP, levels and badges awarded on the server, so the coach and the pages award them the same way. |
| **Wearables** | Fitbit and other devices through the Google Health API, and on Android, Health Connect (steps, sleep, resting heart rate, HRV). A separate consent decides whether the coach may read the readings. |
| **AI coach** | A chat coach that reads and updates the member's own data with tools, replies in their language, accepts voice notes, and handles crisis messages without needing a model. Buttons under a reply open what it saved or the page it suggests. Members can plug in their own model key. |
| **Community** | Pseudonymous or anonymous posts, milestone and goal shares, loves and comments, and an online count. Posts are checked by AI moderation before they are saved, and a post that sounds like a crisis shows the helplines before it goes up. Members can report a post or comment and block a member. The feed loads 20 posts at a time and offers a "new posts" button instead of jumping. |
| **Notifications** | A bell in the top bar plus optional push, in the browser and on the phone, for the daily reminder, weekly report, milestone alerts, the coach's check-ins, and comments and loves on the member's posts (tapping one opens the post), with quiet hours and a discreet mode. |
| **Languages** | English, Malay and Tamil across the app, the coach and push notifications. |
| **Sign-in** | Email and password with a confirmation email and "forgot password" link, or Google. On Android the email links open the app. |
| **App lock** | On Android, an optional fingerprint, face or PIN lock that also hides Guru in the app switcher and blocks screenshots. Off by default. |
| **Admin** | User and AI usage stats, AI analytics, error logs, intervention history and a community reports queue under `/admin`. |
| **Look** | Light, dark or the device setting, built-in backgrounds, and a phone layout with a floating bottom bar. |

## Using the app

### On the web

| Address | What you get |
| --- | --- |
| `/auth` | Sign in or create an account |
| `/onboarding` | First-run setup: what you're recovering from and since when |
| `/` | Home: the counter, today's plan, the week and recent activity |
| `/check-in`, `/journal`, `/goals`, `/coping` | The Recovery section |
| `/progress`, `/achievements`, `/wearables` | The Progress section |
| `/ai-agent` | The coach |
| `/community` | The community feed |
| `/settings` | Profile, appearance, reminders, coach, sharing, AI model and account |
| `/install` | How to install the app on a phone |
| `/admin` | The admin panel (admins only) |

On a phone the five sections sit in a bottom bar, icons only unless the member turns names on in **Settings → Appearance**.

### On Android

The app has the same five sections as tabs: **Today**, **Recovery** (check-in, journal, goals, coping), **Progress** (progress, achievements, health), **Coach** and **Community**, plus Settings from the header. It signs in to the same account and shows the same data as the website. Today and the journal open from the phone's saved copy without signal; saving needs a connection. Links in Guru's emails, and taps on its notifications, open the matching screen.

The app is installed from EAS test builds for now. What each screen does, and how to build it, is in [`mobile/README.md`](mobile/README.md).

## How it works

### Architecture

```mermaid
flowchart LR
  B["Member's browser<br/>React PWA"]
  M["Android app<br/>Expo"]

  subgraph Vercel
    FE["guru-iam<br/>static build"]
    BE["guru-iam-api<br/>FastAPI · region sin1"]
  end

  DB[("Neon Postgres<br/>ap-southeast-1")]
  LLM["Groq · Gemini · SEA-LION"]
  GH["Google Health API"]
  GS["Google sign-in keys"]
  PS["Web push services"]
  EX["Expo push service<br/>and Firebase"]
  CJ["cron-job.org"]
  OP["Opik<br/>optional traces"]

  B --> FE
  B -- "REST, JWT" --> BE
  M -- "REST, JWT" --> BE
  BE --> DB
  BE --> LLM
  BE --> GH
  BE --> GS
  BE --> PS
  BE --> EX
  CJ -- "CRON_SECRET" --> BE
  BE -.-> OP
```

| Piece | Runs in | Job |
| --- | --- | --- |
| `src/` | Browser | The React app: pages, the coach chat, the bell and the service worker for push. |
| `public/sw-push.js` | Service worker | Shows push notifications and opens the right page when one is tapped. |
| `mobile/` | Android phone | The native app: the same screens built with React Native, push through Expo, Health Connect, the app lock. |
| `packages/shared/` | Browser and phone | The API client, the words in three languages, pure logic and design tokens, so both apps behave the same. |
| `backend/main.py`, `backend/app/api/routers/` | Vercel Function | One router per area: `auth`, `profiles`, `recovery`, `goals`, `journal`, `wearables`, `chat`, `coach`, `ai`, `ai_models`, `community`, `notifications`, `push`, `admin`, `cron`. All under `/api/v1`. |
| `backend/app/services/` | Vercel Function | The work behind the routes: achievements, the coach, push encryption, scheduled notifications, moderation, Google Health. |
| `backend/alembic/` | Run by hand | Schema migrations, starting from a baseline of the Supabase schema. |
| cron-job.org | External | Calls the `/cron/*` routes on a schedule. Vercel Hobby crons run at most daily, and reminders need more often. |

Live updates come from React Query polling, refetch on focus and invalidation after the member's own writes. Serverless functions can't hold long-lived connections, and a few seconds' delay is fine here. The community feed doesn't reload itself: every 15 seconds while it's on screen it asks `GET /community/posts/new` how many posts are newer than its top one and shows "N new posts", and older posts load in pages of 20 by keyset (`after=<last post id>`). Love and comment counts are stored on each post and kept in step by triggers, so a page never counts them row by row.

### Sign-in and sessions

```mermaid
sequenceDiagram
  participant B as Browser or app
  participant G as Google
  participant A as API
  participant D as Postgres

  alt Email and password
    B->>A: POST /auth/login
    A->>D: check argon2 hash, rate limit
  else Google
    B->>G: Google's button
    G-->>B: signed ID token
    B->>A: POST /auth/google
    A->>G: Google's public keys (cached)
    A->>D: find or link the account
  end
  A-->>B: 15-minute access token + 30-day refresh token
  B->>A: POST /auth/refresh when the access token runs out
  A->>D: rotate the refresh token
```

- New email accounts get a confirmation link, and "forgot password" sends a reset link, both through the SMTP server in the backend settings. Changing the password signs out every other session.
- Passwords are hashed with argon2. Hashes copied from Supabase (bcrypt) still verify and are rehashed on the next login, so members kept their passwords.
- Refresh tokens rotate on every use and only their SHA-256 hash is stored. A rotated-away token coming back is treated as stolen and ends every session of that user.
- Login, sign-up and Google sign-in are rate-limited per email and per IP, in Postgres, because Vercel instances share no memory.
- Google sign-in checks the token's signature, audience, issuer, expiry and verified email. A new email gets an account with the pseudonym "Anonymous" and goes to onboarding. An existing email is linked; if that account was never confirmed, it loses its password and sessions, so someone who registered an address they don't own can't stay in.
- Every user-owned query filters on the signed-in user, and the tests check that one member can't read or change another's rows. This replaces the 66 row-level security policies Supabase had.

### The AI coach

The coach runs at `POST /api/v1/ai/chat` ([`backend/app/api/routers/coach.py`](backend/app/api/routers/coach.py)). The page sends only the new message. The server loads the conversation's last 10 messages itself, runs four layers, and saves both turns in one transaction.

```mermaid
flowchart TD
    M["User message"] --> S{"Layer 0: crisis phrase?"}
    S -->|"yes"| E["Escalate: log an intervention, take the support route"]
    S -->|"no"| P{"Action waiting for a yes, and the message is a plain yes?"}
    P -->|"yes"| C["Run the confirmed action, a model only words the reply"]
    P -->|"no"| R["Layer 1: router picks data, action, support, chat or all"]
    E --> A["Layers 2 and 3: reply in the user's language, using the route's tools"]
    R --> A
    A --> O["Crisis lines added when needed, both turns saved"]
    C --> O
```

| Layer | What it does | Why |
| --- | --- | --- |
| **0. Safety** | Matches crisis phrases in English, Malay and Tamil. A match skips the router, logs one `ai_interventions` row and puts checked crisis lines under the reply. | It needs no model, so a crisis gets the lines even when no AI provider answers. |
| **1. Router** | A small model labels the message data, action, support, chat or all. When one route's keywords clearly match, the keywords decide and no model is called; they also take over when the model fails. | Each route offers only the tools it needs, which keeps prompts small. |
| **2. Language** | A Malay or Tamil profile setting wins. Otherwise Tamil script, or whole-word Malay or Tanglish keywords, decide. Tamil typed in Latin letters gets a Tanglish reply. | Malay and Tamil go to SEA-LION, which is trained on Southeast Asian languages. |
| **3. Agent** | Chat turns make one call with no tools. Other routes run a tool loop: at most 4 steps, repeated calls cached, a tool that fails twice switched off, then one call without tools for the reply. | Cost and time stay inside Vercel's 60 s limit. |

**Models.** Each use has a chain of `provider:model` entries, set by environment variable and tried in order. A model that errors, times out or hits its free-tier limit hands over to the next. If every model fails, the reply is built in code from the tool results or coping steps.

| Use | Setting | Default chain |
| --- | --- | --- |
| Router | `AI_CHAIN_ROUTER` | Groq gpt-oss-20b → Gemini 3.5 Flash Lite → keyword heuristic |
| Tools, English | `AI_CHAIN_TOOLS_EN` | Groq gpt-oss-120b → Groq gpt-oss-20b → Gemini 3.5 Flash Lite |
| Chat, English | `AI_CHAIN_CHAT_EN` | Groq gpt-oss-20b → Gemini 3.5 Flash Lite |
| Tools, Malay and Tamil | `AI_CHAIN_TOOLS_REGIONAL` | Qwen SEA-LION v4.5 27B → Groq gpt-oss-120b → Gemini 3.5 Flash Lite |
| Chat, Malay and Tamil | `AI_CHAIN_CHAT_REGIONAL` | Qwen SEA-LION v4.5 27B → Gemma SEA-LION v4 27B → Gemini 3.5 Flash Lite |

The free tiers are shared by everyone using the app, so a member can add their own model key in **Settings → AI model**; it's encrypted at rest. The smaller AI features (journal sentiment, meditations, moderation, voice transcription) have chains of their own, listed in [`AI_PLAN.md`](AI_PLAN.md) §7.

**Tools (26).**

| Kind | Tools | How they behave |
| --- | --- | --- |
| **Read (10)** | `get_user_progress`, `get_recent_moods`, `get_active_goals`, `get_recent_journal_entries`, `get_biometric_data`, `get_conversation_context`, `analyze_mood_trend`, `fetch_wearable_insights`, `summarize_weekly_progress`, `generate_relapse_prevention_plan` | Read only the signed-in member's rows. |
| **Write (8)** | `create_goal`, `create_check_in`, `create_journal_entry`, `complete_goal`, `log_coping_activity`, `update_goal`, `edit_journal_entry`, `schedule_reminder` | Use the same services as the pages. An edit runs straight away only when the member wrote the new text. `schedule_reminder` turns on the daily check-in reminder at the time the member said ("8pm", "pukul 8"), after a yes; it asks for a time rather than guessing one, and any other kind of reminder gets an honest answer and a button to Settings → Reminders. |
| **Delete (2)** | `delete_goal`, `delete_journal_entry` | Never run on the first turn. |
| **Support (5)** | `suggest_coping_activity`, `create_action_plan`, `escalate_crisis`, `log_intervention`, `get_community_support_matches` | Peer matches only suggest people who already post under a pseudonym. |
| **Navigation (1)** | `show_app_page` | Puts a button to one of nine pages under the reply. The app has no web addresses, so made-up links are stripped from replies. |

**Buttons under a reply.** The reply's metadata lists the write tools that went through (`done_tools`) and the pages the coach chose to show (`pages`), and the web and the app turn them into buttons such as "Open journal" or "Open coping tools" (`packages/shared/src/logic/coachActions.ts`). A refused write, or one still waiting for a yes, gets no button, so a button never points at nothing.

**Saving only what the member said.** The server, not the prompt, decides whether a write runs. A goal, entry or check-in in the member's own words is saved straight away; words close to theirs are held for a yes, showing what would be saved; words that are mostly the model's are refused, and the model is told to ask. When the member leaves the choice to the coach ("any", "you choose"), its suggestion is held for a yes instead. If a reply still claims something was saved when nothing was, the coach gets one chance to correct it, and otherwise the reply is built in code.

**Safety.**

- Crisis lines: Befrienders KL (24 hours), Talian HEAL, 999 in Malaysia, 988 in the US and findahelpline.com elsewhere. The app adds the numbers; the model is told never to write numbers itself.
- A delete, or an edit whose new text the member didn't write, is saved as a pending action. Only a plain yes on the next message runs it, after the server checks again that the item belongs to the member.
- Emails and phone numbers are removed before any model call, and tool names or traces are stripped from replies.
- Limits: 10 messages a minute and 200 a day per member.

### Reminders and check-ins from the coach

| cron-job.org job | Schedule | Route | What it does |
| --- | --- | --- | --- |
| Notifications | `*/15 * * * *` | `POST /cron/notifications` | Sends the daily reminder, weekly report and milestone alerts chosen for the last 30 minutes, in each member's timezone and language. |
| Proactive check | `0 */4 * * *` | `POST /cron/proactive-check` | For members with push on and coach check-ins allowed, looks for signs of a hard time (missed check-ins, falling mood, strong urges, poor sleep, a recent relapse) and opens a coach conversation with a check-in. |
| Cleanup | `30 3 * * *` | `POST /cron/cleanup` | Removes old delivery rows, presence rows, login attempts and expired refresh-token chains, and reads Expo's push receipts to drop phones that are gone. |

Every job sends `Authorization: Bearer <CRON_SECRET>`. Each reminder appears in the bell for everyone and as a push for members who turned push on, in the browser and on every phone with the app (`services/delivery.py`, through the Expo push service for phones). A run covers the last 30 minutes while running every 15, so one failed run is made up by the next, and `notification_deliveries` stops anything going out twice. Quiet hours skip a reminder, and discreet mode (on by default) hides the text on the lock screen.

### AI observability

Every AI call writes a row to `ai_observability_logs`: the function, the `provider:model` that answered and any that failed before it, tokens, response time, tools called, the router's choice next to what the keyword heuristic would have picked, interventions and errors. The admin panel and `/ai-observability` chart these. When `OPIK_ENABLED` is on, calls are also traced to Opik; message text is only sent there when `OPIK_INCLUDE_TEXT` is true.

## Tech stack

| Layer | Choice | Why |
| --- | --- | --- |
| UI | React 19, TypeScript, react-router 7 | Typed components and the current router. |
| Styling | Tailwind 4, shadcn/ui on Radix | Accessible primitives with one set of design tokens for light and dark. |
| Data | TanStack Query 5 | Caching, polling and invalidation replace Supabase Realtime. |
| Build | Vite 7, Bun workspaces, `vite-plugin-pwa` | Fast builds, an installable app with a push service worker, and one install for the web, the app and the shared package. |
| Mobile | Expo SDK 58, React Native 0.88, Expo Router, React Compiler | One TypeScript codebase for Android now and iPhone later, with native screens rather than a wrapped website. |
| Mobile builds | EAS Build, R8 and resource shrinking for release builds | Cloud builds without a local Android toolchain; the test release APK is 118 MB against 309 MB for the development build. |
| Shared code | `@guru/shared` | The web and the app use the same API client, words and logic, so a fix lands in both. |
| Charts | Recharts | The Progress page and admin charts. |
| API | FastAPI, Pydantic 2 | Async handlers with typed request and response models. |
| Database | Neon Postgres, SQLAlchemy 2 async, Alembic | Serverless Postgres in Singapore next to Vercel `sin1`, with versioned migrations. |
| Auth | PyJWT, pwdlib (argon2 + bcrypt) | Own sessions; bcrypt hashes from Supabase still verify. |
| AI | Groq, Google Gemini, SEA-LION | Free tiers with fallbacks, and SEA-LION for Malay and Tamil. |
| Push | Web Push with VAPID, `http_ece`; Expo push service with Firebase for phones | Standard browser push without a third-party service; Expo's service sends to Android without the server holding Firebase keys. |
| Health on Android | Health Connect (`react-native-health-connect`) | Reads what the phone's apps and watch already record, with the member's permission. |
| Email | Any SMTP server | Confirmation and password-reset emails without a paid email service. |
| Hosting | Vercel (two projects), cron-job.org | Static frontend and Python functions; external cron for runs more often than daily. |
| CI | GitHub Actions | Lint, type check and tests for the frontend, the backend and the app (`.github/workflows/`). |

## Getting started

Requirements: [Bun](https://bun.sh), Python 3.12, and a Postgres for the backend tests (a local one is easiest). For the app: an Android phone or emulator and an [Expo](https://expo.dev) account for EAS builds.

### Frontend

```bash
bun install
cp .env.example .env.local   # optional: the defaults point at a local API
bun run dev                  # http://localhost:8080
```

Other scripts: `bun run lint`, `bun run typecheck`, `bun run test`, `bun run build`.

### Mobile

`mobile/` is a Bun workspace, so `bun install` at the root installs it too. The app uses native modules Expo Go doesn't have, so it runs in a development build:

```bash
bunx eas-cli build --profile development --platform android   # once: an installable development APK
cd mobile
bun run start                                                  # Metro; open it from the development build
```

Other scripts in `mobile/`: `bun run lint`, `bun run typecheck`, `bun run test`. Build profiles, Firebase set-up for push and the Maestro flow are in [`mobile/README.md`](mobile/README.md).

### Backend

```bash
cd backend
python -m venv .venv
.venv/Scripts/activate        # macOS or Linux: source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env          # then fill in the values
alembic upgrade head          # uses DATABASE_URL_DIRECT
uvicorn main:app --reload     # http://localhost:8000, docs at /docs
```

### Environment variables

Names only; real values live in `backend/.env` and `.env.local` (both gitignored) and on Vercel.

**Frontend** (`.env.example`)

| Name | Required | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | In production | The API including `/api/v1`. Unset in development means `http://localhost:8000/api/v1`. |
| `VITE_GOOGLE_CLIENT_ID` | No | Google sign-in client ID. The Google button hides itself while it's empty. |

**Mobile** (set per build profile in `mobile/eas.json`; override in `mobile/.env.local`)

| Name | Required | Purpose |
| --- | --- | --- |
| `EXPO_PUBLIC_API_BASE_URL` | No | The API including `/api/v1`. Defaults to production. |
| `EXPO_PUBLIC_WEB_URL` | No | The website, opened for pages the app doesn't have. |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | For Google sign-in | The same client ID as `VITE_GOOGLE_CLIENT_ID`; the API checks the token's audience against it. |

`EXPO_PUBLIC_*` values are built into the app, so they never hold secrets. The Firebase file for push comes from the EAS secret `GOOGLE_SERVICES_JSON` and isn't committed.

**Backend** (`backend/.env.example`)

| Name | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Neon pooled connection, used by the app. |
| `DATABASE_URL_DIRECT` | Yes | Neon direct connection, used by Alembic. |
| `DATABASE_SSL` | No | `false` only for a local Postgres. |
| `JWT_SECRET` | Yes | Signs access tokens. |
| `CORS_ORIGINS`, `CORS_ORIGIN_REGEX` | Yes / No | Origins allowed to call the API. |
| `ENVIRONMENT` | No | `production` hides `/docs`. |
| `GROQ_API_KEY`, `GOOGLE_API_KEY`, `SEALION_API_KEY` | For AI | Model providers. A blank key leaves that provider out of every chain. |
| `AI_CHAIN_*` | No | Override the model chains. |
| `AI_KEYS_SECRET` | No | Encrypts members' own model keys; blank turns the feature off. |
| `OPIK_ENABLED`, `OPIK_API_KEY`, `OPIK_WORKSPACE` | No | Optional Opik tracing. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | For push | Web push keys (`scripts/generate_vapid_keys.py`). |
| `EXPO_ACCESS_TOKEN` | No | Sent with phone pushes once enhanced push security is on in the Expo project. |
| `CRON_SECRET` | For cron | The bearer token cron-job.org sends. |
| `GOOGLE_HEALTH_CLIENT_ID`, `GOOGLE_HEALTH_CLIENT_SECRET`, `GOOGLE_HEALTH_REDIRECT_URI`, `HEALTH_TOKEN_KEY` | For wearables | Google Health API connection and encryption of the stored tokens. |
| `GOOGLE_SIGNIN_CLIENT_ID` | For Google sign-in | The same client ID as `VITE_GOOGLE_CLIENT_ID`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_SECURITY` | For email | The server for confirmation and password-reset emails. Without `SMTP_HOST` or `SMTP_FROM` no mail is sent. |
| `APP_URL` | For email | The website address the emails link to. |

Features whose settings are missing answer 503 instead of failing at startup.

### Tests

```bash
bun run test                                        # Vitest (web and shared), 354 tests

cd mobile && bun run test                           # Jest (the app), 284 tests

cd backend
export TEST_DATABASE_URL=postgresql://postgres@localhost:5432/guru_test
pytest -q                                           # 1,135 tests
```

The backend suite wipes and migrates the database it's given, so `TEST_DATABASE_URL` must point at a disposable one; `tests/conftest.py` refuses a Neon address. Tests never call a live AI provider, Google or a push service: they use fakes in `tests/`. The app's tests mock the native modules in `mobile/jest.setup.ts`. The counts above were measured on 25 December 2026. Live checks of the coach against real models are separate, in [`backend/evals/`](backend/evals/README.md).

## Deployment

| What | Where | How |
| --- | --- | --- |
| Frontend | Vercel project `guru-iam` | Builds from `main`. |
| API | Vercel project `guru-iam-api`, root `backend/`, region `sin1`, 60 s limit | Builds from `main`. |
| Database | Neon project `guru`, AWS ap-southeast-1 | Migrated by hand with Alembic. |
| Scheduled jobs | cron-job.org | The three jobs in the table above, pointed at the production API. |
| Android app | EAS project `@pravinraj_gg/guru` | `development` and `preview` profiles build APKs for testing; `production` builds an app bundle for Google Play. |

Both `vercel.json` files turn off builds for every branch except `main`, so feature branches don't use the Hobby plan's daily deployment limit. A release goes in this order:

1. `alembic upgrade head` against production, when the release adds a migration.
2. Merge to `main`; Vercel builds the API and the frontend.
3. Check `/health` on the API and sign in on the site.

New environment variables only reach a deployment built after they're added, and `VITE_*` values are built into the page, so add them before the build.

The app talks to the production API, so a backend change reaches it as soon as the API deploys. A change to the app itself needs a new EAS build.

## Project structure

```text
.
├── src/
│   ├── pages/              # one file per route; admin screens in pages/admin/
│   ├── components/         # UI by area: chatbot, community, coping, settings, layout, ui (shadcn)
│   ├── contexts/           # auth, language, theme, chat head
│   ├── hooks/              # data and device hooks (push, voice, level-up, ...)
│   ├── services/           # apiClient.ts: the shared API client set up for the browser
│   └── lib/                # web-only helpers: navigation, class names, tabs
├── mobile/                 # the Android app (Expo)
│   ├── src/app/            # Expo Router routes: tabs, settings, sign-in, crisis help
│   ├── src/screens/        # the screens the routes render, with their tests
│   ├── src/components/     # shared app components: dialogs and sheets, buttons, cards, charts
│   ├── src/lib/            # API set-up, push, Health Connect, voice notes, app lock, Google sign-in
│   ├── plugins/            # config plugins (Health Connect privacy link)
│   ├── app.json, eas.json  # app config and build profiles
│   └── README.md           # what each screen does and how to build it
├── packages/shared/        # @guru/shared: code the web and the phone app share
│   ├── src/api/            # API client and one service per API area
│   ├── src/i18n/           # en.ts, ms.ts, ta.ts
│   ├── src/logic/          # pure helpers: dates, progress, milestones, mood, ...
│   ├── src/theme/          # design tokens generated from src/index.css
│   └── scripts/tokens.ts   # regenerates the tokens
├── public/                 # logo, backgrounds, PWA icons, sw-push.js
├── backend/
│   ├── main.py             # FastAPI app and router registration
│   ├── app/api/routers/    # the HTTP routes
│   ├── app/services/       # business logic; ai/ holds the coach
│   ├── app/models/         # SQLAlchemy models
│   ├── app/schemas/        # Pydantic request and response models
│   ├── alembic/            # migrations, 0001 is the Supabase baseline
│   ├── scripts/            # Supabase data copy, VAPID key generator
│   └── tests/              # pytest suite and provider fakes
├── supabase/               # the old Edge Functions and migrations, kept as reference
├── MIGRATION_PLAN.md       # how the move off Supabase was designed
├── MIGRATION_LOG.md        # what moved and what changed for members
├── AI_PLAN.md              # the coach and AI features in detail
├── DESIGN_PLAN.md          # the redesign's layout and components
├── MOBILE_PLAN.md          # the native app with Expo
└── MEDITATION_AUDIO_PLAN.md # recorded meditations to replace the device voice
```

## Security and privacy

- **What's stored:** the account (email, password hash or Google link), the profile and pseudonym, and the recovery data the member enters: check-ins, journal, goals, relapses, coach conversations, and wearable readings if connected.
- **What others see:** only community posts, under the member's pseudonym or as anonymous. Goal and milestone shares are opt-in each time. Replies under an anonymous post come back from the API with no name, so the author can't be found through their own replies, and moderators don't see who wrote an anonymous post either.
- **Reports and blocks:** a member stops seeing what they report and anything from a member on either side of a block. Reports from three members hide a post or comment from everyone but its author until a moderator keeps, restores or removes it. Community notifications never carry a name and skip blocked members.
- **AI:** messages go to the model providers in the chains above, with emails and phone numbers removed first. Wearable data reaches the coach only after a separate consent. Opik never gets message text unless `OPIK_INCLUDE_TEXT` is set.
- **Secrets at rest:** members' own model keys and Google Health tokens are encrypted; refresh tokens are stored as hashes.
- **Notifications:** discreet mode is on by default and keeps recovery details off the lock screen.
- **On the phone:** the session is kept in the phone's secure storage. The optional app lock asks for a fingerprint, face or PIN, hides Guru in the app switcher and blocks screenshots. Health Connect readings are read only with the member's permission, and reach the AI only if they agreed.
- **Deleting:** Settings → Account can reset the recovery data or delete the account and everything it owns.
- **Third-party scripts:** Google's sign-in script loads only on `/auth`, and only when Google sign-in is configured.
- **Not loaded:** analytics or ad trackers.

## Limitations

- The Android app isn't on Google Play yet; testers install EAS builds. There's no iPhone app yet: iPhone members use the website, installed to the home screen.
- Health Connect is Android only; on iPhone, wearables come through the website's Google Health connection.
- Guided meditations are read by the device's own voice, which sounds robotic. Recorded audio is planned ([#278](https://github.com/PravinRaj01/guru-iam/issues/278), [`MEDITATION_AUDIO_PLAN.md`](MEDITATION_AUDIO_PLAN.md)).
- The coach can turn on only the daily check-in reminder; there are no other kinds of reminder yet.
- The AI providers' free tiers are shared by every member, so on a busy day the coach falls back to slower models. A member's own key avoids that.
- Google sign-in works only on the listed origins, so Vercel preview builds have email sign-in only. Google doesn't translate its button into Tamil.
- Web push on iPhone needs the app installed to the home screen.
- Live updates are polling, so another member's post can take up to 15 seconds to show as "new posts".

## Background and credits

Guru began as an entry to the Commit To Change hackathon (Health, Fitness & Wellness track and Best Use of Opik), built by **Pravin Raj** (lead) and **Lakxmita Pannirchelven**.

Thanks to the free tiers of Groq, Google Gemini, AI Singapore's SEA-LION, Neon, Vercel and cron-job.org, and to the shadcn/ui, Radix and Lucide projects.

Bugs and ideas: [open an issue](https://github.com/PravinRaj01/guru-iam/issues).

## License

[MIT](LICENSE).

*Because for the battles no one talks about, you shouldn't have to fight alone.*

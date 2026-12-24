# Guru: native mobile app plan (React Native + Expo)

Guru runs today as a PWA: React 19 + Vite on Vercel, talking to the FastAPI API on Vercel and Neon Postgres. This plan adds a **full native app**, built with React Native and Expo. It uses the same API, the same accounts and the same data. The web app stays and keeps working; the two are siblings.

Tracking issue: #211. Each part below gets its own issue, branch and PR, the same as the migration (epic #1) and the redesign (epic #134).

---

## Contents

1. [Goal and scope](#1-goal-and-scope)
2. [Decisions](#2-decisions)
3. [Architecture](#3-architecture)
4. [Repo layout](#4-repo-layout)
5. [Shared code](#5-shared-code)
6. [Backend changes](#6-backend-changes)
7. [Screens and navigation](#7-screens-and-navigation)
8. [Native capabilities](#8-native-capabilities)
9. [Design on native](#9-design-on-native)
10. [Libraries](#10-libraries)
11. [Auth, data and offline](#11-auth-data-and-offline)
12. [Builds, environments and releases](#12-builds-environments-and-releases)
13. [Store requirements](#13-store-requirements)
14. [Testing and CI](#14-testing-and-ci)
15. [Parts, size and order](#15-parts-size-and-order)
16. [Verification](#16-verification)
17. [Risks](#17-risks)
18. [Costs](#18-costs)
19. [References](#19-references)

---

## 1. Goal and scope

**Goal:** a Guru app in the Play Store (Android first, iOS after), with the member's whole recovery loop native:
- check in;
- write in the journal;
- set goals;
- use coping tools;
- talk to the coach;
- see progress;
- take part in the community;
- get reminders.

It should also do what a PWA can't do well:
- reliable push on every phone;
- health data straight from the phone;
- an app lock;
- a store listing.

**In scope (member features):**

| Section | Screens |
|---|---|
| Outside the app | Welcome, sign in, sign up, forgot password, reset password, confirm email, onboarding |
| Today | Dashboard |
| Recovery | Check-in, Journal, Goals, Coping tools |
| Progress | Progress, Achievements, Health (wearables) |
| Coach | Chat, conversations |
| Community | Feed, post, comments |
| Account | Notifications, Settings, sign out, delete account |

**Out of scope, staying web-only:**
- the admin screens (`/admin/*`);
- the developer view and AI observability (`/ai-observability`, `/dev/blocks`);
- the install page (`/install`), since the store replaces it;
- the long landing story. The app opens on a short welcome screen instead.

---

## 2. Decisions

### Made (by the owner, December 2026)

- **Full native app**, not a WebView or Capacitor wrapper, and not Expo "DOM components" for whole screens.
- **React Native with Expo**: managed workflow, development builds, EAS Build, EAS Submit and EAS Update.
- **Same backend.** No second API. Every route the app needs already exists, except the few additions in §6.

### Confirmed by the owner (23 December 2026)

| Decision | Proposal | Why |
|---|---|---|
| Where the app lives | Same repo, `mobile/` folder, Bun workspaces | One PR can change the API, the web and the app together. Expo supports Bun workspaces and sets up Metro by itself. |
| Web app location | Stays at the repo root | Moving it to `apps/web` would touch every config and the Vercel setup for no gain. |
| Shared code | `packages/shared/`: plain TypeScript, no React, no DOM | No React import means no duplicate-React risk between the web's React and the app's. |
| Navigation | Expo Router (file-based), bottom tabs for the 5 sections | Matches the web's 5 sections. Deep links come free from the file routes. |
| Styling | NativeWind (Tailwind classes on native) on the same tokens. Fallback: a small `StyleSheet` theme built from the same tokens. | Keeps the web's class vocabulary. Part M1 confirms the NativeWind version that matches Expo's current SDK and Tailwind 4, and falls back if it doesn't. **M1 took the fallback** (see below). |
| Platforms | Android first. iOS in Part M13. | iOS needs the paid Apple account and HealthKit work. Android covers most members first. |
| Push | Expo Push Service (to FCM and APNs), called from FastAPI | No Firebase SDK in the app, one sender for both platforms, and receipts tell us when a device is gone. |

### Decided (23 December 2026)

1. **App identifier: `app.guru.mobile`**, for the Android package name and the iOS bundle ID. It can never change once published. Play only checks that it is unused; owning a matching domain isn't required.
2. **Health data:** Health Connect on the phone (later HealthKit) **as well as** the Google Health API connection the web uses.
3. **App lock** with fingerprint or face: yes, off by default (Part M9).

### Settled in Part M1

1. **Styling: the `StyleSheet` theme.** NativeWind's stable release (4.2) needs Tailwind 3, and its Tailwind 4 support is still a release candidate (5.0 rc). The web is on Tailwind 4, so the app uses a small theme (`mobile/src/theme.ts`) built from the shared tokens instead. NativeWind can be revisited once 5.0 is stable.
2. **Icons: `expo-symbols`**, not `lucide-react-native`. The native tab bar only takes SF Symbols (iOS) and Material Symbols (Android) names, so the rest of the app uses the same two sets through `SymbolView` for one consistent look, with no extra SVG dependency.
3. **SDK 58** (React Native 0.88, React 19.3.0). The root `package.json` pins React to 19.3.0 for the web too, so the workspace has a single React.

### Still open (needed by Part M12)

1. **Store name**: "Guru" alone is likely taken. Options: "Guru: Sober Days", "Guru Recovery".
2. **Play developer account**: personal or organisation. A new personal account must run a closed test with a set number of testers for a set number of days before production; check Play's current rule when the account is made. An organisation account skips that but needs a D-U-N-S number.

---

## 3. Architecture

```mermaid
flowchart LR
  subgraph Phone["Phone (Expo app)"]
    UI["Screens (Expo Router)"]
    RQ["React Query"]
    SS["SecureStore: session"]
    HC["Health Connect / HealthKit"]
    PN["expo-notifications"]
  end
  subgraph Web["Browser (PWA, unchanged)"]
    WUI["React + Vite"]
  end
  SH["packages/shared: API client core, types, i18n, logic"]
  API["FastAPI on Vercel (sin1)"]
  DB[("Neon Postgres")]
  EXPO["Expo Push Service"]
  FCM["FCM / APNs"]

  UI --> RQ --> SH
  WUI --> SH
  SH -->|"HTTPS + JWT"| API --> DB
  HC -->|"daily summaries"| UI
  API -->|"push tickets"| EXPO --> FCM --> PN
```

| Piece | Runs in | Job |
|---|---|---|
| `mobile/` | the phone | screens, navigation, native features |
| `packages/shared/` | both apps (bundled) | API calls and token refresh, request and response types, the en/ms/ta strings, pure logic (streaks, password strength, validation) |
| `src/` | the browser | the PWA, unchanged except for importing from `packages/shared` |
| `backend/` | Vercel | the same API, plus device push tokens and the Expo push sender |
| Expo Push Service | Expo | forwards each push to Google (FCM) or Apple (APNs) |

---

## 4. Repo layout

```text
guru-iam/
├── package.json              # web app + workspaces: ["packages/*", "mobile"]
├── src/                      # the PWA (unchanged location)
├── backend/                  # FastAPI
├── packages/
│   └── shared/
│       ├── package.json      # "@guru/shared"; its only dependency is date-fns
│       └── src/
│           ├── api/          # client core, endpoints, types (from src/services)
│           ├── i18n/         # en.ts, ms.ts, ta.ts, fill() (from src/i18n)
│           ├── logic/        # passwordStrength, dates, progress, milestones, mood, …
│           └── theme/        # colour tokens as data (generated, §9)
│   └── scripts/tokens.ts      # writes theme/tokens.ts from src/index.css
└── mobile/
    ├── app.json              # name, identifier, plugins, scheme "guru"
    ├── eas.json              # development / preview / production profiles
    ├── assets/images/        # icon, adaptive icon, splash, logo
    └── src/
        ├── app/              # Expo Router routes only (§7)
        ├── screens/          # screen bodies the routes render
        ├── components/       # native building blocks
        ├── providers/        # theme, language, React Query
        ├── lib/              # storage adapter, API set-up, sections; later push, health, deep links
        └── theme.ts          # shared tokens + spacing, fonts, touch size
```

- **Bun stays the package manager** everywhere (`bun.lock`, one lockfile for the workspace).
- **One React for the workspace.** The root `package.json` pins `react` and `react-dom` to the version Expo's SDK asks for (19.3.0 for SDK 58), so Bun installs a single copy. `packages/shared` imports neither. Each SDK upgrade moves the pin.
- **Vercel keeps building the web from the root.** Its install now includes the app's packages (about two minutes for a clean install); the web build doesn't read `mobile/`.
- **Native folders aren't committed.** `android/` and `ios/` are generated by prebuild (or on EAS) from `app.json`.

---

## 5. Shared code

What moves to `packages/shared` in Part M0. The web app switches its imports to it in the same PR, with no change in behaviour.

| From (web) | To (shared) | Change needed |
|---|---|---|
| `src/i18n/{en,ms,ta}.ts`, `fill()` | `shared/src/i18n/` | none; the web's `LanguageContext` stays in `src/` |
| `src/services/apiClient.ts` | `shared/src/api/client.ts` | three web-only bits become options passed in (below) |
| `src/services/*Service.ts` (auth, profile, recovery, journal, goals, community, chat, notifications, wearables, ai) | `shared/src/api/` | only their imports change |
| `src/lib/` pure helpers: passwordStrength, dates, progress, milestones, mood, sentiment, relativeTime, achievements, notificationText, errors, timezones | `shared/src/logic/` | none; the web-only ones (navigation, utils, segmented, backgrounds, admin ranges, openOrigin, refreshAfterSave) stay |
| colour tokens in `src/index.css` | `shared/src/theme/tokens.ts` | generated by a script (§9) |

`apiClient.ts` had four web-only parts. Each app now passes them to `configureApi({ baseUrl, storage, lock, watchStorage })` once at start-up (the web in `src/services/apiClient.ts`, imported first by `main.tsx`):
- **Base URL:** it reads `import.meta.env.VITE_API_BASE_URL`. The web passes that; the app passes `process.env.EXPO_PUBLIC_API_BASE_URL`.
- **Session storage:** it uses `localStorage` (`guru_session`). The web passes a localStorage adapter; the app passes an `expo-secure-store` adapter.
- **One refresh at a time:** it uses `navigator.locks` so only one tab renews the token. The app has no tabs, so it leaves `lock` out; the client already runs one renewal at a time within a runtime. The backend rotates the refresh token on every use, so two renewals at once would sign the member out.
- **Other tabs:** the web passes `watchStorage` (the `storage` event) so a sign-out in one tab reaches the others. The app leaves it out.
- **Query strings** are built with `URLSearchParams` rather than `new URL()`, which needed `window.location`.

The storage is synchronous, so the app uses `expo-secure-store`'s synchronous `getItem`/`setItem`. A lint rule keeps `window`, `document`, `localStorage`, `navigator`, `location`, `import.meta` and React out of `packages/shared/src`, and the package is type-checked strictly on its own.

**Stays per app:** every component, React contexts (language, theme, auth state), React Query hooks, and anything that touches the DOM or native modules.

---

## 6. Backend changes

The API already covers every screen. Six things change, each in the part that needs it.

### B1. Device push tokens (Part M8)

Today `push_subscriptions` holds one **web push** subscription per user (`user_id` is unique), sent with VAPID by `backend/app/services/push.py`.

- **New table `push_devices`:**
  - `id`, `user_id` (FK users, cascade), `token` (unique), `platform` (`android` / `ios`), `created_at`, `last_seen_at`;
  - several rows per user, one per phone.
- **New routes**, behind `require_user`:
  - `POST /push/devices` registers or refreshes a token;
  - `DELETE /push/devices/{token}` removes it.
  
  The app calls them after permission is granted and on sign-out.
- **New sender `services/expo_push.py`:**
  - POSTs batches of up to 100 to `https://exp.host/--/api/v2/push/send`;
  - retries 429 and 5xx with backoff;
  - deletes the row on a `DeviceNotRegistered` ticket;
  - sends an `EXPO_ACCESS_TOKEN` (Sensitive) once enhanced push security is turned on in the Expo project.
- **One delivery path:** `push.deliver` becomes "send to every channel the member has" (web subscription plus devices). The scheduled reminders, weekly report, milestone alerts, supporter notifications and the `/push/test` route all reach phones without their own changes. The discreet lock-screen text (`_lock_screen`) applies to both channels.
- **Receipts:** `/cron/cleanup` (already daily) also fetches receipts for tickets sent in the last day and drops devices that are gone. Ticket IDs live in a small `push_tickets` table, or on `notification_deliveries` if that table fits.
- **Tests:**
  - user A can't register a token for, or delete, user B's device;
  - a gone device is removed;
  - discreet mode applies to device pushes.
- **Built (#236):** `services/delivery.py` is the one path: each message goes to the browser and to every phone in one Expo batch, and counts as sent when any of them takes it. A token belongs to whoever registered it last, so a phone that changes accounts moves with it. Tickets live in `push_tickets`; `/cron/cleanup` reads receipts at least 15 minutes old and forgets tickets after a day. Each message type has an Android channel (`expo_push.CHANNELS`). "Reset account" removes the phones with the web subscription; the app registers again on its next start.

### B2. Google sign-in from the app (Part M2)

`services/google_signin.py` verifies the ID token against one audience, `GOOGLE_SIGNIN_CLIENT_ID` (the web client).

- The app's native Google sign-in passes that same **web client ID** as its server client ID, so the ID token's `aud` is still the web client and the backend needs no change.
- Android also needs an **Android OAuth client** in the same Google Cloud project: package name plus the SHA-1 fingerprints of the EAS upload key and the Play app-signing key. iOS needs an iOS client.
- If a token arrives with a platform client as its audience instead, accept a list: `GOOGLE_SIGNIN_CLIENT_IDS`, comma-separated, with the old name still read.
- **Built (#226, Android):** `react-native-nitro-google-signin` with the web client ID; tokens arrive with the web client as audience, so the backend is unchanged. Its config plugin is left out of `app.json` for now: on Android it does nothing without Firebase files, and it refuses to run without an iOS URL scheme. It goes in with the iOS client.

### B3. Links that open the app (Part M11)

Confirm-email and reset-password emails link to `APP_URL/confirm-email?token=…` and `/reset-password?token=…`. On a phone with the app, those should open the app.
- Android App Links: `public/.well-known/assetlinks.json` (package name plus the SHA-256 signing fingerprints).
- iOS Universal Links (Part M13): `public/.well-known/apple-app-site-association`.
- Both served from `guru-iam.vercel.app` by the web project. No API change.
- Without the app, the same links keep opening the web pages.
- **Built (#252, App Links):** `confirm-email` and `reset-password` routes sit outside the signed-in and signed-out guards, read `?token=` and call the same endpoints as the web pages. `app.json` has one `autoVerify` intent filter for both paths. `assetlinks.json` lists the EAS signing key's SHA-256; the Play app-signing key's fingerprint is added in M12, once Play holds that key. Android verifies the links only on a build that includes the intent filter, so the next development build is the first to open them.

### B4. Health data from the phone (Part M10)

`POST /biometric-logs` (`routers/wearables.py`) already stores sleep, heart rate and steps.
- The app reads daily summaries from Health Connect (Android) or HealthKit (iOS) and posts them there, with `source` set to `health_connect` or `healthkit`.
- The `source` column's allowed values grow if it's constrained.
- The Google Health API connection the web uses (`/wearables/google/*`) stays for web members.

### B5. Push copy for taps (Part M8)

Every push message carries a `url` (for example `/check-in`, `/achievements`), which `public/sw-push.js` opens on the web. The app maps the same paths to its routes, so the payload doesn't change. Check that each scheduled message type has a `url`.
- **Checked (#236):** daily reminder `/check-in`, weekly report `/progress`, milestone `/achievements`, coach check-in `/ai-agent?conversation=…`, tests `/settings`. The app maps them in `mobile/src/lib/notification-routes.ts`; a page the app doesn't have yet opens its section.

### B6. Smaller items

- **CORS:** no change. Native requests aren't subject to CORS.
- **Rate limits** (`login_attempts`): no change. Phones on mobile data share IP addresses, but the limit is per email and IP, so it isn't tightened.
- **App version check** (optional): `GET /meta/app` returns the minimum supported app version, so an old build can ask the member to update after a breaking API change. It isn't needed while the API only adds fields.

---

## 7. Screens and navigation

**Routes in `mobile/app/` (Expo Router):**

```text
app/
├── _layout.tsx               # providers: QueryClient, language, theme, auth gate
├── (auth)/                   # shown when signed out
│   ├── welcome.tsx           # logo, tagline, 3 short points, Sign in / Create account
│   ├── sign-in.tsx
│   ├── sign-up.tsx
│   ├── forgot-password.tsx
│   ├── reset-password.tsx    # opened by the email link (B3)
│   └── confirm-email.tsx     # opened by the email link (B3)
├── onboarding.tsx            # the same 2 questions as the web
├── check-in.tsx              # over the tabs: opened from Today, Recovery and reminders (M3)
├── (tabs)/                   # 5 sections, bottom tab bar
│   ├── index.tsx             # Today
│   ├── recovery/             # Journal, Goals, Coping (top tabs), with a way into Check-in
│   ├── progress/             # Progress, Achievements, Health (top tabs)
│   ├── coach/                # chat; conversations list in a sheet
│   └── community/            # feed; post/[id] for comments
├── notifications.tsx         # the bell's list, full screen
└── settings/                 # sections as in the web Settings
```

**Web route to native screen:**

| Web route | Native | Notes |
|---|---|---|
| `/auth` | `(auth)/welcome`, `sign-in`, `sign-up` | The long landing story becomes a 3-point welcome. The store listing tells the story. |
| `/onboarding` | `onboarding` | same questions and API |
| `/` | `(tabs)/index` | hero day counter, today's check-in, goal and coping cards |
| `/check-in` | `check-in` | mood, urges and notes, a native slider and a haptic on save; outside the tabs so Back returns to whoever opened it |
| `/journal` | `recovery/journal` | voice entry with `expo-audio` → `POST /ai/transcribe` |
| `/goals` | `recovery/goals` | |
| `/coping` | `recovery/coping` | breathing animation with Reanimated; meditations |
| `/progress` | `progress/index` | charts (§10) |
| `/achievements` | `progress/achievements` | level-up as a full-screen moment with haptics |
| `/wearables` | `progress/health` | Health Connect or HealthKit connect, plus the web connection's status |
| `/ai-agent`, chat head | `coach/index` | `POST /ai/chat`; conversations from `/conversations` |
| `/community` | `community/index`, `community/post/[id]` | refetch on focus and every 15 s while open, as the web does |
| bell popover | `notifications` | `/notifications` list, read, unread, delete |
| `/settings` | `settings/*` | theme, language, reminders, discreet, AI model, app lock, reset data, delete account |
| `/confirm-email`, `/reset-password` | `(auth)/confirm-email`, `reset-password` | opened by links (B3) |
| `/privacy`, `/terms` | open the web page in an in-app browser | one source of truth for legal text |

**Navigation rules:**
- **Bottom tabs:** the 5 sections. Icons alone unless the member turns labels on, as on the web phone bar.
- **Sections with several pages** show them as top tabs under the header.
- **Built (#238, Recovery):** one screen, `(tabs)/recovery`, with a check-in card and a segmented bar for Journal, Goals and Coping, picked by `?tab=`. `appRoute` sends `/journal`, `/goals` and `/coping` there, and Today's plan opens Goals and Coping in the app. Left on the website for now: the journal's trigger check and tone insights, AI goal suggestions, sharing a finished goal (M7) and AI coping strategies. Meditations are read by the phone's text-to-speech and can't pause on Android, so they play or stop.
- **Built (#240, Coach):** `(tabs)/coach` with two sheets: `chats` (the conversations) and `crisis-help`, both form sheets so the chat stays behind them. `appRoute` sends `/ai-agent?conversation=X` to that chat. The first message makes the conversation, as on the web. Voice input follows the AI model setting: shared AI sends audio to Groq, an own model uses its transcription model, and the microphone is off when it has none. Left on the website for now: the tool chips under a reply, the floating chat head, and choosing or setting up an AI model.
- **Built (#242, Progress):** `(tabs)/progress` with a segmented bar for Progress and Achievements, picked by `?tab=`; `appRoute` sends `/progress` and `/achievements` there, and `/wearables` to the section until M10. The month calendar shows a tapped day under the grid instead of a dialog. The level-up moment is a full-screen route (`level-up`) opened from the tabs layout, so it shows wherever XP is earned; the web's dialog now uses the same shared words and level maths. Left on the website for now: Health (M10).
- **Built (#245, Community):** `(tabs)/community` with three form sheets: `post/[id]` (comments), `share-milestone` (`?goal=` for a finished goal) and `edit-post`. The feeds and stats poll at `COMMUNITY_POLL_MS` only while the tab is in front, and a heartbeat goes every minute while it is open, unless the app is in the background. A love changes on screen at once, then the feed reloads. The picture shared outside Guru is drawn in the sheet, captured at 1080 px with `react-native-view-shot` and handed to `expo-sharing`. Both are native modules, so they need a new development build. Today's Share Milestone and a finished goal's Share to community open the sheet. The tab placeholder is gone now that every tab is built. Left on the website for now: the automatic milestone post (`useMilestoneAutoShare`).
- **Built (#247, Settings):** `settings/index` lists the sections and `settings/[section]` shows one, with the web's section ids, so `appRoute` sends `/settings#reminders` (and the web's old anchors such as `#ai-model`) to that section. Each section saves its own keys on top of the saved `notification_preferences`, as the web's `useSaveProfile` does. Dropdowns are the `@expo/ui` Picker, and times use its date-time picker (a dialog on Android). The app lock uses `expo-local-authentication`, with the phone's PIN as the fallback, and `expo-screen-capture`: `FLAG_SECURE` on Android, the app-switcher blur on iOS. Its setting lives in SecureStore; the lock screen is a `Modal` from `LockProvider`, shown at launch for a saved session and after the chosen time in the background. Android's PIN screen backgrounds the app, so that doesn't count as leaving. Both packages are native modules, so they need a new development build. Left on the website: background pictures, menu labels, the floating chat button and the developer view.
- **Built (#249, Health):** `react-native-health-connect` 5.2.0 (6.x needs React Native 0.89) with its config plugin and `expo-build-properties` for minSdk 26; the manifest asks for `READ_STEPS`, `READ_SLEEP`, `READ_RESTING_HEART_RATE` and `READ_HEART_RATE_VARIABILITY` only. The server keeps a `phone_health_links` row per member and platform (migration 0014) with the connection time, the last sync and the AI choice, and `/wearables/phone/{platform}` reads, connects, saves up to 14 days and disconnects. Phone readings reach the shared AI models only with consent on that link or the member's own model, like Google's (#106). A day's summary follows the Google sync: steps and resting heart rate for the day, HRV averaged, sleep from the sessions that end that day. The page is `progress?tab=health`, and `appRoute` sends `/wearables` there. Left for later: HealthKit (M13).
- **Built (#250, Health Connect privacy link):** `mobile/plugins/with-health-privacy.js` replaces the library's config plugin. Both ways Health Connect opens the app's privacy policy (`ACTION_SHOW_PERMISSIONS_RATIONALE` up to Android 13, the `VIEW_PERMISSION_USAGE` alias from 14) go to a small native activity that opens `https://guru-iam.vercel.app/privacy` and closes, instead of the main activity. The policy's Health data section now covers Health Connect as the declaration below describes.
- **Coach:** one tab, not a floating chat head. A floating head fights native gestures, and the coach is one of the 5 sections already.
- **Sheets:** `@gorhom/bottom-sheet` for comments, conversations, the share-milestone composer and confirmations, with swipe to close.
- **Android back button:** closes a sheet first, then goes back a screen, then leaves the app from a tab root.

---

## 8. Native capabilities

| Capability | How | Part |
|---|---|---|
| Push notifications | `expo-notifications`: ask after onboarding with a one-line reason, register the token (B1), open the right screen on tap (B5) | M8 |
| Notification channels (Android) | "Reminders", "Milestones", "Community", "Coach", so members can mute one kind in system settings | M8 |
| Discreet lock screen | the server already sends discreet text when the member chose it; nothing extra on the phone | M8 |
| Voice notes | `expo-audio` records, upload to `POST /ai/transcribe` (multipart), the same limits as the web | M4 |
| Health data | Health Connect (Android) and HealthKit (iOS) through community libraries with Expo config plugins; read sleep, resting heart rate, steps, HRV; daily summaries to `/biometric-logs` (B4); permission asked from the Health screen only | M10 |
| App lock | `expo-local-authentication`: fingerprint or face, falling back to the phone's PIN; asked on open and after the app has been in the background for a set time; off by default | M9 |
| Secure session | `expo-secure-store` for the session (§11) | M2 |
| Haptics | `expo-haptics`: light tap on check-in save, success on a goal done, a stronger pattern on level-up; off when the system says reduce motion | M3 |
| Share | the native share sheet for a milestone card (an image from `react-native-view-shot`), never with the member's name unless they choose | M7 |
| Keep screen awake | `expo-keep-awake` during guided breathing and meditation | M4 |

---

## 9. Design on native

The app follows `DESIGN_PLAN.md` (sections, tokens, the big sober-days hero, mixed colours, centred headers) and the five UX laws (`ux-laws`) on every screen.

- **Tokens, from one source:**
  - a script (`packages/shared/scripts/tokens.ts`) reads the HSL variables from `src/index.css` for light and dark;
  - it writes `shared/src/theme/tokens.ts`;
  - the web keeps its CSS; the app reads the TypeScript file;
  - a test fails if the two drift.
- **Colours:** the same token names (`background`, `card`, `primary`, `brand`, `success`, `warning`, `mood-*`, `chart-1..5`, `band`). Hex values only in the logo, as on the web.
- **Type:** Alfa Slab One for the wordmark and the day counter (`expo-font`); the system font for everything else. Tamil and Malay render with the system fonts on Android and iOS.
- **Light, dark, system:** the same three choices as the web, saved on the device. "System" follows the phone (`useColorScheme`).
- **Building blocks, mapped:**

  | Web | Native |
  |---|---|
  | Card, Button, Input, Badge (shadcn) | `mobile/src/components/*` with the same names and variants |
  | Dialog, AlertDialog | bottom sheet (`@gorhom/bottom-sheet`) |
  | vaul drawer | bottom sheet |
  | Tabs | top tabs (`@react-navigation/material-top-tabs` inside Expo Router) |
  | Toast (`use-toast`) | a small native toast (`burnt` or similar) |
  | Recharts | §10 |
  | lucide-react | `expo-symbols` (SF Symbols on iOS, Material Symbols on Android; §2) |
- **Accessibility:**
  - every control has `accessibilityLabel` and `accessibilityRole`;
  - touch targets at least 44 pt;
  - font scaling respected up to the largest system size;
  - reduced motion respected (Reanimated `useReducedMotion`);
  - TalkBack and VoiceOver checked on each part's screens.
- **Checked per screen:** light, dark, a small phone (360 dp wide), a large phone, Tamil, and the largest font size.

---

## 10. Libraries

| Need | Choice | Why |
|---|---|---|
| Framework | Expo (current stable SDK when M1 starts), React Native, TypeScript | managed native builds, OTA updates, no Mac needed for iOS builds |
| Navigation | Expo Router | file routes, typed links, deep links |
| Server data | `@tanstack/react-query` 5 (as the web) with `focusManager` wired to `AppState` | the same hooks pattern as the web |
| Persisted cache | `@tanstack/query-async-storage-persister` with MMKV or AsyncStorage | opens instantly with the last data (§11) |
| Styling | a token `StyleSheet` theme (`mobile/src/theme.ts`; §2) | the same tokens as the web without a second Tailwind version |
| Animation | `react-native-reanimated`, `react-native-gesture-handler` | breathing, sheets, level-up |
| Sheets | `@gorhom/bottom-sheet` | swipe to close, snap points, keyboard handling |
| Charts | `react-native-svg` with a small chart component of our own (picked in M6, #242) | the web's mood/urge/sleep/HR/steps small multiples, following the dataviz rules; Skia added several MB and both kits fought one-series-one-axis-with-gaps |
| Icons | `expo-symbols` | the names the native tab bar takes, used everywhere for one look (§2) |
| Session | `expo-secure-store` | the Keystore or Keychain, not plain storage |
| Google sign-in | `react-native-nitro-google-signin` (picked in #226) | Android Credential Manager, which Google now recommends, without a paid tier. Expo's guide also lists `@react-native-google-signin/google-signin`. |
| Push | `expo-notifications`, `expo-device` | Expo push tokens (B1) |
| Audio | `expo-audio` | voice notes |
| Health | `react-native-health-connect` (Android), `@kingstinct/react-native-healthkit` (iOS), with their config plugins | read on-device health data. Check both are maintained for the SDK in use when M10 starts. |
| Lock | `expo-local-authentication` | fingerprint or face |
| Tests | `jest-expo`, `@testing-library/react-native` | the same style as the web's Vitest + Testing Library |

Every library that needs native code means a **development build** (not Expo Go). That's the default from Part M1.

---

## 11. Auth, data and offline

- **Session:**
  - the same 15-minute access token and 30-day refresh token as the web;
  - stored in SecureStore through the shared client (§5);
  - renewed before expiry, and once more on a 401.
  
  The app signs in separately from the browser; the two don't share a session.
- **Remember me:** always on in the app. A phone app is expected to stay signed in. The app lock (§8) covers the shared-phone case.
- **Sign-out:** revokes the refresh token (`POST /auth/logout`), removes this phone's push token (B1), and clears SecureStore and the query cache.
- **Delete account:**
  - Settings → Delete account calls the existing `DELETE /auth/me`, after a confirmation that names what is removed;
  - Play and Apple both require in-app account deletion;
  - the store listing also links a web page for it.
- **Offline:**
  - the last data is cached on the phone (persisted React Query), so Today, Journal and Progress open without signal and say they're offline;
  - writes (check-in, journal entry) **need a connection in the first release**; the button says so instead of failing silently;
  - an offline queue for check-ins and journal entries is a later part, only if members ask.
- **Privacy:**
  - nothing personal goes into logs or crash reports;
  - push previews follow the discreet setting;
  - the screenshot in the app switcher is blurred while the app lock is on.

---

## 12. Builds, environments and releases

- **EAS profiles (`mobile/eas.json`):**

  | Profile | For | API | Distribution |
  |---|---|---|---|
  | `development` | day-to-day work on a phone or emulator | local API (LAN address) or the Neon dev branch's API | internal (APK) |
  | `preview` | testing a PR's build on real phones | production API, test accounts | internal (APK) |
  | `production` | the store | production API | Play (AAB), later App Store |
- **Env vars** (names only; values in EAS environment variables and the kit at `../guru-vercel-switch/`, never in git):

  | Name | Where | Type |
  |---|---|---|
  | `EXPO_PUBLIC_API_BASE_URL` | app, per profile | public |
  | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | app | public (the same client as `VITE_GOOGLE_CLIENT_ID`) |
  | `EXPO_ACCESS_TOKEN` | API (`guru-iam-api`) | Sensitive |
  | Android upload keystore, FCM v1 service-account key | EAS credentials | managed by EAS |
- **Versioning:**
  - `version` is the member-facing version (`1.0.0`);
  - `android.versionCode` and `ios.buildNumber` auto-increment in EAS;
  - the API stays backwards-compatible: new fields only, nothing removed while a released app reads it.
- **Over-the-air updates:**
  - EAS Update ships JavaScript-only fixes without a store review, on a `production` channel tied to the runtime version;
  - anything that changes native code (a new library, a permission) needs a new store build.
- **Release flow:** PR → preview build → internal testers → merge → production build → Play internal testing → closed testing → production rollout (staged, 10% → 50% → 100%).

---

## 13. Store requirements

**Google Play (Part M12):**
- **Developer account:** see §2, open decision 3.
- **Store listing:**
  - name;
  - short and full description in English, Malay and Tamil;
  - icon (512 px), feature graphic (1024×500), phone screenshots;
  - category Health & Fitness;
  - the `promo-images` skill can write the image prompts.
- **Privacy policy URL:** `https://guru-iam.vercel.app/privacy`. Check it covers the app (push tokens, health data, voice notes, AI).
- **Data safety form:**
  - collected: email, health and fitness data, app activity, the content of messages to the AI;
  - all encrypted in transit;
  - deletion available.
- **Health apps declaration:** required for a recovery app. Health Connect permissions also need their own declaration and a stated use. Draft (#249), to check against the form at submission:
  - **Data types:** read only: Steps, Sleep, Resting heart rate, Heart rate variability. No writes, no background reads, and nothing older than two weeks.
  - **Use:** shown to the member on their Progress page and in their history next to check-ins, mood and urges, so they can see how sleep and activity relate to cravings. With the member's agreement, or through their own AI model, the coach and insights take the readings into account.
  - **Sharing:** sent to Guru's server over TLS and stored with the member's account. Not sold, not used for ads, not shared with data brokers. Readings reach a third-party AI model only after the member agrees in the app, or when they set up their own model.
  - **Deletion:** Start over and Delete account remove every reading; disconnecting stops the sync.
  - **Privacy link:** the policy's Health data section says the above, and Health Connect's permission sheet opens it (#250).
- **Account deletion:** the in-app path plus a web URL (§11).
- **Content rating questionnaire:** the app talks about addiction and links crisis resources. Answer accurately.
- **Target API level:** whatever Play requires at submission. Expo's current SDK targets it.
- **Testing track:** internal → closed (with the tester count and days Play requires) → production.

**Apple App Store (Part M13):**
- Apple Developer Program, App Store Connect listing, App Privacy details.
- HealthKit usage strings, push entitlement, Sign in with Apple. Apple's guideline 4.8 asks an app with Google sign-in to also offer an equivalent login that limits data to name and email, lets people hide their email and doesn't track. Sign in with Apple is the simplest way to meet it: a new `POST /auth/apple` route, built like `/auth/google`.
- TestFlight, then review. Recovery content gets extra review attention, so the crisis resources must be easy to find.

---

## 14. Testing and CI

- **Unit and screen tests:**
  - `jest-expo` with React Native Testing Library, in `mobile/`;
  - each screen gets a test for its main path, plus empty, loading and error states;
  - the same rule as the web: tests never call live providers.
- **Shared package:** Vitest tests move with the code they cover and run with the web's suite; `client.test.ts` sets the client up the way the app will. The web's own `src/services/apiClient.test.ts` covers the browser setup.
- **Backend:** pytest for B1–B4, with user A / user B isolation tests as for every router.
- **CI (GitHub Actions):** a `mobile` job on changes under `mobile/` or `packages/`: typecheck, lint, jest. EAS builds run from EAS (or EAS Workflows) on merge to `main`, not on every push, to stay inside the free build quota.
- **End-to-end (from Part M3):** Maestro flows on an Android emulator: sign in → check in → see it on Today; sign out.
- **Manual pass per part:**
  - a real Android phone, light and dark, Tamil;
  - the largest font;
  - TalkBack;
  - offline open.

---

## 15. Parts, size and order

Each part is one issue, one branch and one PR, merged by the owner. Sizes are rough: S about a day of work, M two to three, L a week.

| Part | What | Depends on | Size |
|---|---|---|---|
| **M0** | Workspaces; `packages/shared` with i18n, API client factory, services and pure logic; the web switched to it with no change in behaviour; token script and drift test | — | M |
| **M1** | Expo app in `mobile/`: Expo Router, providers, theme tokens, fonts, light/dark/system, language switch, bottom tabs with placeholder screens, CI job, first Android development build on EAS | M0 | M |
| **M2** | Welcome, sign in, sign up, forgot password, native Google sign-in (B2), SecureStore session, onboarding, sign-out | M1 | M |
| **M3** | Today (hero counter, today's card) and Check-in; haptics; persisted cache; first Maestro flow | M2 | M |
| **M4** | Recovery: Journal with voice notes, Goals, Coping tools (breathing, meditations, keep awake) | M3 | L |
| **M5** | Coach: chat, conversations sheet, voice input, crisis resources visible | M2 | M |
| **M6** | Progress: charts, Achievements, level-up moment | M3 | M |
| **M7** | Community: feed, post, comments sheet, loves, share-milestone with the native share sheet | M2 | M |
| **M8** | Push: B1 backend (`push_devices`, Expo sender, receipts) and B5 checks; app permission prompt, channels, token registration, tap-to-open; notifications screen | M2 | L |
| **M9** | Settings: theme, language, reminders, discreet, AI model, reset data, delete account, app lock | M8 | M |
| **M10** | Health: Health Connect read and sync to `/biometric-logs` (B4); Health screen; Play health declarations drafted | M6 | M |
| **M11** | App Links for confirm-email and reset-password (B3); `assetlinks.json` | M2 | S |
| **M12** | Play release: store listing in 3 languages, data safety, content rating, closed test, staged production rollout | M1–M11 | M |
| **M13** | iOS: Apple account, Sign in with Apple (`/auth/apple`), HealthKit, Universal Links, TestFlight, review | M12 | L |

Suggested order: M0 → M1 → M2 → M3 → M8 (push early, because it's the biggest reason to have an app) → M4 → M5 → M6 → M7 → M9 → M10 → M11 → M12, then M13.

---

## 16. Verification

**Per part:**
- [ ] The web still passes: `bun run typecheck`, `bun run lint`, `bun run test`, `bun run build`
- [ ] The app passes typecheck, lint and jest in `mobile/`
- [ ] Backend changes: `pytest` green and `alembic check` clean, with migrations run on the Neon dev branch first and on production only with the owner's OK
- [ ] The screen checked on a real Android phone in light, dark, Tamil, the largest font and TalkBack, against the five UX laws, with screenshots in the PR

**Before the store (end of M12):**
- [ ] An existing web member signs in on the app with their old password and sees the same history
- [ ] A check-in made on the phone shows on the web within one refresh, and the other way round
- [ ] A daily reminder arrives on the phone at the chosen hour; discreet mode hides the text on the lock screen; tapping it opens Check-in
- [ ] Sign-out removes the phone's push token (no push after sign-out)
- [ ] Delete account removes the member's data and signs out everywhere
- [ ] The app opens offline with the last data and says it's offline
- [ ] A confirm-email link opens the app on a phone that has it, and the web page on one that doesn't
- [ ] A crash-free internal test week on at least 3 different Android phones

---

## 17. Risks

| Risk | Effect | What we do |
|---|---|---|
| Duplicate React in the monorepo | runtime errors in the app | `packages/shared` imports no React; `bun pm why react` checked in CI for `mobile/` |
| NativeWind lags Tailwind 4 or the current SDK | styling stalls | decide in M1; fall back to a token `StyleSheet` theme |
| Health libraries not ready for the SDK in use | Health screen delayed | M10 is late in the order and independent; the web's Google Health connection still works |
| Play review of a health or recovery app | release delayed | declarations drafted in M10, privacy policy checked early, accurate content rating |
| Closed-testing rule for new personal accounts | days of waiting before production | start the closed test as soon as M3 is usable, not at the end |
| API change breaks an old app build | members on old versions see errors | additive API changes only; the optional `/meta/app` minimum-version check (B6) |
| Push credentials misconfigured | silent failures | receipts checked by `/cron/cleanup`; `/push/test` on a real phone in M8 |
| Two front ends to maintain | slower feature work | shared API client, types, strings and logic; each new feature's PR covers both, or names the follow-up issue |

---

## 18. Costs

| Item | Cost | When |
|---|---|---|
| Google Play developer account | US$25, once | before M12 (earlier if the closed test starts early) |
| Apple Developer Program | US$99 a year | M13 only |
| EAS Build / Submit / Update | free tier first: limited builds a month, queued | from M1; a paid plan only if the queue or quota gets in the way |
| Expo Push Service | free | M8 |
| Backend (Vercel, Neon) | no change expected: one more table and a small sender | M8 |

---

## 19. References

- Expo: [monorepos](https://docs.expo.dev/guides/monorepos/), [Google authentication](https://docs.expo.dev/guides/google-authentication/), [sending notifications](https://docs.expo.dev/push-notifications/sending-notifications/), [push setup](https://docs.expo.dev/push-notifications/push-notifications-setup/), [development builds](https://docs.expo.dev/develop/development-builds/introduction/), [EAS Build](https://docs.expo.dev/build/setup/), [EAS Update](https://docs.expo.dev/eas-update/introduction/)
- In this repo:
  - [`DESIGN_PLAN.md`](DESIGN_PLAN.md): sections, tokens, screens;
  - [`MIGRATION_PLAN.md`](MIGRATION_PLAN.md): the API and auth design;
  - [`AI_PLAN.md`](AI_PLAN.md): coach and AI features;
  - [`backend/app/services/push.py`](backend/app/services/push.py): today's web push sender;
  - [`packages/shared/src/api/client.ts`](packages/shared/src/api/client.ts): the shared client, and [`src/services/apiClient.ts`](src/services/apiClient.ts): its browser setup.

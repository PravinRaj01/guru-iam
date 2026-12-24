# Guru for Android and iOS

The native Guru app, built with Expo (SDK 58) and React Native. It talks to the same FastAPI backend as the web app and shares its words, API client and design tokens through [`@guru/shared`](../packages/shared). The plan, decisions and parts are in [`MOBILE_PLAN.md`](../MOBILE_PLAN.md).

What it does so far:

- **Email links (M11):** on Android, confirm-email and reset-password links from Guru's emails open the app when it is installed (App Links on `guru-iam.vercel.app`, verified through `public/.well-known/assetlinks.json`). Confirming works signed in or out and then offers the next step: the community, finishing setup, or signing in. A reset link asks for the new password twice, with the strength meter from sign-up; an expired one offers to send a new link. Without the app the links open the website as before. iPhone (Universal Links) comes with M13.
- **Settings (M9):** Settings lists the web's seven sections, each on its own screen. Profile has the display name, recovery focus and time zone. Appearance has the mode and language. Reminders has notifications on this phone, the daily reminder and its time, the weekly report's day and time, and milestone alerts. Coach has check-ins and how often, and quiet hours. Sharing and privacy has what supporters see, supporter updates, the discreet lock-screen text and the app lock. AI says what the shared models receive and sets up your own model in three steps. Account has sign out, start over and delete the account. A section's changes wait for its save button, which says whether everything is saved. The app lock is off by default and kept on the phone. Once on, Guru asks for the fingerprint, face or the phone's PIN when it opens, and again after one or five minutes away (or every time). It also hides its screen in the app switcher; on Android that blocks screenshots of Guru too. Links to `/settings#reminders` and the other sections open the matching section. The web's background pictures, menu labels and floating chat button stay on the web.
- **Health (M10):** the Progress tab's third page. On Android, Health Connect brings in steps, sleep, resting heart rate and HRV from the apps and watch on the phone. Connecting asks first where the readings may go: the shared AI models (after agreeing) or only your own model. Then Health Connect asks what Guru may read, and the last two weeks come in. After that the app syncs when it opens or comes back to the front, at most every three hours, and Sync now does it at once. Each day is one row with `source` set to `health_connect`, and a second sync of a day updates it. The page also shows the website's Google Health connection, with Sync now; connecting Google still happens on the website. Links to `/wearables` open this page. The privacy policy link in Health Connect's permission sheet opens Guru's privacy policy (`plugins/with-health-privacy.js`). iPhone (HealthKit) comes with M13.
- **Community (M7):** the Community tab shows the week in figures (members, milestones, loves, comments) and who is online, then four feeds: Latest, Popular (most loved or most comments), Week and Mine. It refreshes every 15 seconds while it is open. You can love a post, open its comments in a sheet to read them, add one or delete your own, and edit or delete your own posts. The server checks every post and comment, and the app says why one was refused or asks you to confirm your email first. Share Milestone (on Today, in the Community tab, and on a finished goal) posts your days sober or the goal. It is anonymous unless your privacy setting shares milestones. It can also send a picture of the milestone, without your name, through the phone's share sheet. The website's automatic milestone post isn't in the app.
- **Progress (M6):** the Progress tab has two pages, Progress and Achievements (`/progress?tab=progress|achievements`; the website's `/progress` and `/achievements` links, the weekly report and milestone pushes open them). Progress sums up the chosen range (7 days to 12 months), charts mood, urges, sleep, heart rate and steps, and can show each region as a table; a month calendar shows check-ins and setbacks, and a tapped day lists what was logged. Achievements shows your level, XP and the next achievement to aim for, then the catalogue by category. When new XP passes a level, a full-screen moment with a firm haptic opens, wherever the XP was earned.
- **Coach (M5):** the Coach tab opens your latest chat with the AI coach, or a coach check-in's own chat when you tap one. You can start one from four suggestions, write, or speak: a voice note becomes text in the box, and a line says where the audio goes. Replies show their headings, lists and bold, and buttons under a reply open what the coach saved (Open journal, Open goals, …). The chat's name opens a sheet with your chats, where you can open, rename or delete one, or start a new one. A red Help button is always in the bar: it opens a sheet that calls 999, Befrienders KL or Talian HEAL with one tap, or finds a helpline in another country.
- **Recovery (M4):** the Recovery tab has the way into the check-in, then Journal, Goals and Coping as three pages (`/recovery?tab=journal|goals|coping`; the website's `/journal`, `/goals` and `/coping` links open them). The journal writes, edits, deletes, searches and checks an entry's tone, and takes a voice note: the phone records it and the server turns it into text, which is added to the entry. Goals have a day tracker, an add and edit form, and a success tap when one is reached. Coping has box breathing (a Reanimated dot round a square), guided meditations read aloud by the phone, quick strategies and today's affirmation; the screen stays on during breathing and meditations. The journal opens from the phone's saved copy without signal; saving needs a connection.
- **Notifications (M8):** reminders, weekly reports, milestones and coach check-ins reach the phone as well as the browser. Today asks once, with a reason, before the phone's own prompt; Settings shows whether they're on, sends a test, or opens the phone's settings when they're blocked. Each kind has its own Android channel (Reminders, Milestones, Community, Coach), so one can be muted. A tap opens the matching screen. The bell in the header opens the notification list. Signing out stops pushes to the phone.
- **Today and Check-in (M3):** Today greets you, with a red Help button beside the greeting that opens the crisis lines, and shows your days sober (with a live clock and the next milestone), today's plan, your check-in streak and last mood; you can record a relapse there. The check-in is mood, urges and notes in three steps, with a light tap on save. The last data is kept on the phone, so Today opens without signal and says it's offline; saving needs a connection.
- **Signing in (M2):** a welcome screen, sign in, sign up and forgot password with email, plus Google sign-in on Android through the phone's own account picker; onboarding (what you're recovering from, the start date). The session is kept in SecureStore and the app stays signed in.
- **The shell (M1):** five tabs (Today, Recovery, Progress, Coach, Community), each filled in by a later part, and Settings for appearance, language and signing out.

## Running it

Everything installs from the repo root, since `mobile/` is a Bun workspace:

```bash
bun install            # at the repo root
cd mobile
bun run start          # Metro; open it in the development build
bun run android        # Metro, then open the app on a connected Android device or emulator
```

The app uses packages Expo Go doesn't ship (`expo-dev-client`, and more native modules in later parts), so day-to-day work runs in a **development build**:

```bash
bunx eas-cli build --profile development --platform android   # installable APK
```

## Commands

| Command (in `mobile/`) | What it does |
|---|---|
| `bun run start` | starts Metro |
| `bun run lint` | `expo lint` (eslint-config-expo) |
| `bun run typecheck` | `tsc --noEmit` |
| `bun run test` | Jest with `jest-expo` and React Native Testing Library |

CI (`.github/workflows/mobile.yml`) runs lint, typecheck and tests on changes under `mobile/` or `packages/`. Native builds run on EAS, not in CI.

### End-to-end flows (Maestro)

`.maestro/check-in.yaml` signs in, checks in, looks for it on Today and signs out. It needs [Maestro](https://maestro.mobile.dev), an Android emulator or phone with the app installed (a `preview` build, so it doesn't wait for Metro), the phone in English, and a **test** account that has finished onboarding. The flow saves a real check-in for that account.

```bash
maestro test -e MAESTRO_EMAIL=... -e MAESTRO_PASSWORD=... .maestro/check-in.yaml
```

The account is passed in, never written in the file. Maestro isn't in CI yet.

## Environment

These values have production defaults in `src/lib/api.ts` and are set per build profile in `eas.json`. Override them locally in `mobile/.env.local` (gitignored).

| Variable | Purpose |
|---|---|
| `EXPO_PUBLIC_API_BASE_URL` | the FastAPI base URL, ending in `/api/v1` |
| `EXPO_PUBLIC_WEB_URL` | the web app, opened for pages the app doesn't have yet |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | the Google web client (the web's `VITE_GOOGLE_CLIENT_ID`); Google sign-in asks for an ID token with this audience, which the API checks |

`EXPO_PUBLIC_*` values are built into the app and readable by anyone with it: never put a secret in one.

## Builds

| Profile (`eas.json`) | Output | For |
|---|---|---|
| `development` | APK with the dev client | working on the app |
| `preview` | APK | testers |
| `production` | app bundle (AAB), version code raised by EAS | Google Play |

Release builds (`preview` and `production`) are shrunk with R8 and resource shrinking (`expo-build-properties` in `app.json`): the `preview` APK is 118 MB against 309 MB for the `development` one. A Play bundle is smaller again per phone, since each phone gets only its own CPU's code.

`android/` and `ios/` aren't committed; EAS (or `expo prebuild`) generates them from `app.json`. The app ID is `app.guru.mobile` on both platforms.

### Push on Android (Firebase)

Android hands Expo a push token only when the app has a Firebase config, and Expo needs a key to send through Google (FCM). Both come from one Firebase project; the existing Google Cloud project (the one with the sign-in clients) can be added to Firebase.

1. Firebase console: add an Android app with the package `app.guru.mobile`, then download its `google-services.json`.
2. Store it as an EAS file variable, for every environment: `eas env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --visibility secret --environment development --environment preview --environment production`. `app.config.js` passes it to the build. Locally it can sit in `mobile/` (gitignored).
3. Firebase console → Project settings → Service accounts → **Generate new private key**, then upload the JSON at expo.dev → the project → Credentials → Android → `app.guru.mobile` → **FCM V1 service account key**. Delete the downloaded file afterwards; it isn't kept anywhere else.
4. Make a new build. Settings → Push notifications → **Send a test notification** checks the whole path.

A build without the Firebase file still runs; turning notifications on then says it couldn't.

Google sign-in is a native module, so it needs a build made after it was added. In an older development build the Google button stays hidden. On Android, Google recognises the app by its package name and signing certificate: the SHA-1 of each signing key (the EAS key now, the Play app-signing key later) must be on the Android OAuth client in the same Google Cloud project as the web client. A missing one shows up as Google sign-in failing, or closing right after an account is picked.

## Layout

```text
mobile/
├── app.json              # name, app ID, icons, splash, plugins
├── app.config.js         # app.json plus the Firebase file for push
├── eas.json              # build profiles
├── jest.setup.ts         # mocks for native modules and navigation
├── assets/images/        # icon, adaptive icon layers, splash, logo
└── src/
    ├── app/              # Expo Router routes only
    │   ├── _layout.tsx   # fonts, providers, and the gate: signed out, onboarding or the app
    │   ├── (auth)/       # welcome, sign-in, sign-up, forgot-password
    │   ├── onboarding.tsx
    │   ├── check-in.tsx  # over the tabs, so Today, Recovery and reminders can open it
    │   ├── notifications.tsx # the list behind the bell
    │   ├── (tabs)/       # the five sections (native bottom tabs)
    │   └── settings.tsx
    ├── screens/          # screen bodies the routes render (recovery/ holds journal, goals and coping)
    ├── components/       # AppText, Button, Card, TextField, FormAlert, Stepper, loading/error/offline states, …
    ├── providers/        # auth, push, theme, language, React Query
    ├── test-utils/       # a fake API and the providers, for tests
    ├── lib/              # device storage, API set-up, saved query cache, haptics, Google sign-in, push, where a notification opens, auth errors, the section list
    └── theme.ts          # shared tokens + spacing, fonts, touch size
```

## Notes

- **Styling** is a `StyleSheet` theme built from the tokens the web's `src/index.css` generates (`bun run tokens` in `packages/shared`). Colours come from `useTheme().colors`; don't hard-code them.
- **Icons** are `expo-symbols`: an SF Symbol name for iOS and a Material Symbol name for Android.
- **Words** come from `@guru/shared/i18n`. Add a key to `en.ts`, `ms.ts` and `ta.ts` together.
- **Storage** (`src/lib/storage.ts`) is SecureStore with synchronous calls, so the shared API client can read the session without waiting.
- **Saved data** (`src/lib/query-cache.ts`): React Query's cache is kept in AsyncStorage for up to 7 days, so screens open with the last data. Sign-out removes it. Data screens show `OfflineNote` when what they show came from there because a refresh failed.
- **Push** (`src/lib/push.ts`, `src/providers/push-provider.tsx`): the token is saved with `POST /push/devices` on every start once allowed, and removed with `DELETE /push/devices/{token}` before sign-out. If the session was already refused, the next account to sign in on the phone takes the token over. A tap opens `appRoute(data.url)` (`src/lib/notification-routes.ts`): the web path every push carries, mapped to the app's screen or the section that will hold it.
- **Haptics** go through `src/lib/haptics.ts` (`tapSaved` for a save, `tapSuccess` for a goal reached), which skips them when the system asks for reduced motion.
- **Voice notes** (`src/screens/recovery/journal/voice-note.tsx`) record mono AAC at 64 kbit/s with `expo-audio` and stop themselves at 4 minutes, well under the server's 4 MB limit. The file goes to `POST /ai/transcribe` through `transcribeFile` in `@guru/shared` (React Native uploads `{ uri, name, type }`). The recording isn't kept. The microphone, speech and keep-awake modules need a build made after M4.
- **Coach** (`src/screens/coach/`): `use-coach.ts` holds the queries and the send, which shows your message at once and gives it back to the box if it fails. A reply that used a tool (a goal set, a check-in logged) refreshes the other screens. Voice input shares `src/lib/use-voice-recorder.ts` with the journal. `src/components/markdown-text.tsx` reads the small set of Markdown the coach writes. The crisis lines come from `@guru/shared/logic/crisis`, which the web's help card also uses.
- **Charts** (`src/components/trend-chart.tsx`) are drawn with `react-native-svg`: one series and one axis each, a gap where nothing was logged, a tap reads the nearest day under the chart, and every chart region has a table view. The series and summary numbers come from `@guru/shared/logic/progress`, as on the web.
- **Level-up** (`src/lib/use-level-up.ts`, mounted in the tabs layout) compares the profile's XP with its level using `levelForXp` from `@guru/shared/logic/achievements`, saves the new level, then opens `/level-up`. With reduced motion the moment appears without movement or vibration.
- **Meditations** are read by the phone's own text-to-speech (`expo-speech`), in English like the web's. Android can't pause speech, so a meditation plays or stops; long scripts are spoken in pieces under the engine's length limit.
- **Tests** use React Native's `FormData` (set in `jest.setup.ts`) and Reanimated's Jest resolver (in `package.json`).
- **Install packages** with `bunx @expo/agent-cli install <package>` so versions match the SDK. Put test and lint tools in `devDependencies`.

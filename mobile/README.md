# Guru for Android and iOS

The native Guru app, built with Expo (SDK 58) and React Native. It talks to the same FastAPI backend as the web app and shares its words, API client and design tokens through [`@guru/shared`](../packages/shared). The plan, decisions and parts are in [`MOBILE_PLAN.md`](../MOBILE_PLAN.md).

What it does so far:

- **Signing in (M2):** a welcome screen, sign in, sign up and forgot password with email, plus Google sign-in on Android through the phone's own account picker; onboarding (what you're recovering from, the start date). The session is kept in SecureStore and the app stays signed in.
- **The shell (M1):** five tabs (Today, Recovery, Progress, Coach, Community) with placeholder screens that open each page on the website, and Settings for appearance, language and signing out.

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

`android/` and `ios/` aren't committed; EAS (or `expo prebuild`) generates them from `app.json`. The app ID is `app.guru.mobile` on both platforms.

Google sign-in is a native module, so it needs a build made after it was added. In an older development build the Google button stays hidden. On Android, Google recognises the app by its package name and signing certificate: the SHA-1 of each signing key (the EAS key now, the Play app-signing key later) must be on the Android OAuth client in the same Google Cloud project as the web client. A missing one shows up as Google sign-in failing, or closing right after an account is picked.

## Layout

```text
mobile/
├── app.json              # name, app ID, icons, splash, plugins
├── eas.json              # build profiles
├── jest.setup.ts         # mocks for native modules and navigation
├── assets/images/        # icon, adaptive icon layers, splash, logo
└── src/
    ├── app/              # Expo Router routes only
    │   ├── _layout.tsx   # fonts, providers, and the gate: signed out, onboarding or the app
    │   ├── (auth)/       # welcome, sign-in, sign-up, forgot-password
    │   ├── onboarding.tsx
    │   ├── (tabs)/       # the five sections (native bottom tabs)
    │   └── settings.tsx
    ├── screens/          # screen bodies the routes render
    ├── components/       # AppText, Button, Card, TextField, FormAlert, Stepper, …
    ├── providers/        # auth, theme, language, React Query
    ├── test-utils/       # a fake API and the providers, for tests
    ├── lib/              # device storage, API set-up, Google sign-in, auth errors, the section list
    └── theme.ts          # shared tokens + spacing, fonts, touch size
```

## Notes

- **Styling** is a `StyleSheet` theme built from the tokens the web's `src/index.css` generates (`bun run tokens` in `packages/shared`). Colours come from `useTheme().colors`; don't hard-code them.
- **Icons** are `expo-symbols`: an SF Symbol name for iOS and a Material Symbol name for Android.
- **Words** come from `@guru/shared/i18n`. Add a key to `en.ts`, `ms.ts` and `ta.ts` together.
- **Storage** (`src/lib/storage.ts`) is SecureStore with synchronous calls, so the shared API client can read the session without waiting.
- **Install packages** with `bunx @expo/agent-cli install <package>` so versions match the SDK. Put test and lint tools in `devDependencies`.

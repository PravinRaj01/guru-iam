// The app's API client: the shared client (@guru/shared/api/client) set up for
// a phone. The session lives in SecureStore. There are no tabs to coordinate,
// so no lock or storage watcher: the client already runs one token renewal at
// a time on its own. The root layout imports this module first.
import { configureApi } from "@guru/shared/api/client";

import { deviceStorage } from "@/lib/storage";

/** Set per EAS build profile in eas.json; the live API otherwise. */
export const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || "https://guru-iam-api.vercel.app/api/v1";

/** The website, for anything the app doesn't have yet. */
export const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL || "https://guru-iam.vercel.app";

/**
 * Google sign-in asks for an ID token for the web client, the audience the
 * API checks (GOOGLE_SIGNIN_CLIENT_ID). It is public: the website ships it too.
 * Android needs no client ID of its own here; Google matches the app by its
 * package name and signing certificate.
 */
export const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || "200457370183-nlvf0uo4olvfgs14a5j71tge0vtqoh7b.apps.googleusercontent.com";

configureApi({ baseUrl: API_BASE_URL, storage: deviceStorage });

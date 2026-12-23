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

configureApi({ baseUrl: API_BASE_URL, storage: deviceStorage });

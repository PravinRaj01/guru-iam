// What to tell the member when a save or an AI call fails: the server's own
// message when it answered (it says why, as on the web), that the phone has no
// connection when the request never got through, or the screen's own failure
// text for anything else (a bug in the app shouldn't read as being offline).
import { ApiError } from "@guru/shared/api/client";
import type { TranslationKey } from "@guru/shared/i18n";

/**
 * The request never got an answer: no connection, or the server out of reach.
 * `expo/fetch` (the app's fetch since SDK 58) throws "fetch failed: …";
 * React Native's own fetch throws a TypeError "Network request failed".
 */
export function isNetworkError(error: unknown): boolean {
  if (!(error instanceof Error) || error instanceof ApiError) return false;
  return error.message.startsWith("fetch failed") || /network request failed/i.test(error.message);
}

export function problemText(error: unknown, t: (key: TranslationKey) => string, fallback: TranslationKey): string {
  if (error instanceof ApiError) return error.message || t(fallback);
  return t(isNetworkError(error) ? "mobile.needsConnection" : fallback);
}

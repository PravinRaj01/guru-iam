// What to tell the member when a save or an AI call fails: the server's own
// message when it answered (it says why, as on the web), or that the phone
// has no connection when it didn't.
import { ApiError } from "@guru/shared/api/client";
import type { TranslationKey } from "@guru/shared/i18n";

export function problemText(error: unknown, t: (key: TranslationKey) => string, fallback: TranslationKey): string {
  if (!(error instanceof ApiError)) return t("mobile.needsConnection");
  return error.message || t(fallback);
}

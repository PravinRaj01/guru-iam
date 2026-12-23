// What to tell someone when an auth call fails, in the web's words.
import { ApiError } from "@guru/shared/api/client";
import type { TranslationKey } from "@guru/shared/i18n";

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A field problem (shown under the field) or a form problem (shown above the button). */
export type AuthProblem = { field: "email"; text: TranslationKey } | { form: TranslationKey; offerSignIn?: boolean };

export function authProblem(error: unknown, action: "signIn" | "signUp" | "reset" | "save"): AuthProblem {
  if (!(error instanceof ApiError)) {
    // fetch itself failed: offline, or the API couldn't be reached.
    return { form: error instanceof TypeError ? "auth.offline" : "auth.somethingWrong" };
  }
  if (error.status === 401 && action === "signIn") return { form: "auth.wrongCredentials" };
  if (error.status === 409 && action === "signUp") return { form: "auth.emailTaken", offerSignIn: true };
  if (error.status === 429) return { form: "auth.tooMany" };
  // The server's email check is stricter than the pattern above.
  if (error.status === 422) return { field: "email", text: "auth.emailInvalid" };
  if (error.status === 503 && action === "reset") return { form: "reset.unavailable" };
  return { form: "auth.somethingWrong" };
}

/** The email check every form makes before calling the server. */
export function emailError(value: string): TranslationKey | null {
  if (!value) return "auth.emailRequired";
  if (!EMAIL.test(value)) return "auth.emailInvalid";
  return null;
}

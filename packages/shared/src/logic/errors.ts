/** A readable message from anything a `catch` can receive. */
export function errorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}

/** The error's name (e.g. "AbortError", "NotAllowedError"), or "" when it has none. */
export function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "";
}

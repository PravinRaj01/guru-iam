// The Google client ID for the "Continue with Google" button (#168), and
// whether this build has one. In its own file so components can share it.
export const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || undefined;

/** Whether the Google button can show at all on this build. */
export const GOOGLE_SIGN_IN_CONFIGURED = Boolean(GOOGLE_CLIENT_ID);

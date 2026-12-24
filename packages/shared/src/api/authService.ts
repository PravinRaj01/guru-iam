// Sign-in, sign-up and sign-out against the FastAPI /auth routes, plus `auth`:
// a stand-in for the parts of the old auth client the app still calls, with the same
// return shapes, so those call sites only change their import.
import {
  apiClient,
  clearSession,
  getStoredSession,
  getValidSession,
  onSessionChange,
  saveSession,
  updateStoredUser,
  type AuthUser,
  type Session,
  type SessionResponse,
} from "./client";

export type { AuthUser, Session } from "./client";

export const signIn = async (email: string, password: string): Promise<Session> => {
  const response = await apiClient.post<SessionResponse>(
    "/auth/login",
    { email, password },
    { auth: false },
  );
  return saveSession(response);
};

export const signUp = async (
  email: string,
  password: string,
  pseudonym?: string,
  language?: string,
): Promise<Session> => {
  const response = await apiClient.post<SessionResponse>(
    "/auth/signup",
    // The language picks the wording of the confirmation email (#145).
    { email, password, pseudonym: pseudonym?.trim() || null, language: language ?? null },
    { auth: false },
  );
  return saveSession(response);
};

/** Signs in with the ID token from Google's button (#168). A new email gets
 * an account, then onboarding. */
export const signInWithGoogle = async (credential: string): Promise<Session> => {
  const response = await apiClient.post<SessionResponse>("/auth/google", { credential }, { auth: false });
  return saveSession(response);
};

export const signOut = async (): Promise<void> => {
  const session = getStoredSession();
  clearSession();
  if (!session) return;
  try {
    // Revokes the refresh token on the server. The access token stays valid
    // until it expires (at most 15 minutes) but is no longer stored anywhere.
    await apiClient.post("/auth/logout", { refresh_token: session.refresh_token }, { auth: false });
  } catch {
    // Offline: the local sign-out has already happened.
  }
};

/** The current user with roles as the server sees them now. */
export const fetchCurrentUser = async (): Promise<AuthUser | null> => {
  const session = await getValidSession();
  if (!session) return null;
  const user = await apiClient.get<AuthUser>("/auth/me");
  return user;
};

/** Reloads the signed-in user from the server and keeps the stored copy in step. */
export const refreshCurrentUser = async (): Promise<AuthUser | null> => {
  const user = await fetchCurrentUser();
  if (user) updateStoredUser(user);
  return user;
};

// --- emailed links (#145) ---------------------------------------------------

/** Confirms the address the link was sent to. Works signed in or not. */
export const confirmEmail = async (token: string): Promise<void> => {
  await apiClient.post("/auth/email/confirm", { token }, { auth: false });
};

/** Emails the signed-in member a new confirmation link. */
export const resendConfirmation = async (): Promise<void> => {
  await apiClient.post("/auth/email/resend", {});
};

/** Emails a reset link if the address has an account. The answer is the same either way. */
export const requestPasswordReset = async (email: string): Promise<void> => {
  await apiClient.post("/auth/password/forgot", { email }, { auth: false });
};

/** Sets a new password from a reset link and signs in; every other session ends. */
export const resetPassword = async (token: string, password: string): Promise<Session> => {
  const response = await apiClient.post<SessionResponse>(
    "/auth/password/reset",
    { token, password },
    { auth: false },
  );
  return saveSession(response);
};

/** Changes the password (send the current one), or adds one to an account
 * made with Google (send a Google ID token from the last few minutes) (#260).
 * This device gets a fresh session; every other session ends. */
export const changePassword = async (input: {
  newPassword: string;
  currentPassword?: string;
  googleCredential?: string;
}): Promise<Session> => {
  const response = await apiClient.post<SessionResponse>("/auth/password", {
    new_password: input.newPassword,
    current_password: input.currentPassword ?? null,
    google_credential: input.googleCredential ?? null,
  });
  return saveSession(response);
};

type AuthEvent = "SIGNED_IN" | "SIGNED_OUT";

export const auth = {
  async getUser(): Promise<{ data: { user: AuthUser | null }; error: null }> {
    const session = await getValidSession();
    return { data: { user: session?.user ?? null }, error: null };
  },

  async getSession(): Promise<{ data: { session: Session | null }; error: null }> {
    return { data: { session: await getValidSession() }, error: null };
  },

  async signOut(): Promise<{ error: null }> {
    await signOut();
    return { error: null };
  },

  onAuthStateChange(callback: (event: AuthEvent, session: Session | null) => void) {
    const unsubscribe = onSessionChange((session) =>
      callback(session ? "SIGNED_IN" : "SIGNED_OUT", session),
    );
    return { data: { subscription: { unsubscribe } } };
  },
};

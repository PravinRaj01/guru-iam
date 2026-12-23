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
  type AuthUser,
  type Session,
  type SessionResponse,
} from "@/services/apiClient";

export type { AuthUser, Session } from "@/services/apiClient";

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
): Promise<Session> => {
  const response = await apiClient.post<SessionResponse>(
    "/auth/signup",
    { email, password, pseudonym: pseudonym?.trim() || null },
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

// Who is signed in, and where that sends them (MOBILE_PLAN.md §11). The
// session lives in SecureStore through the shared client, which renews it and
// tells us when the user changes. After a sign-in the profile is loaded before
// the status changes, so a new account goes straight to onboarding without the
// tabs flashing first.
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import * as authService from "@guru/shared/api/authService";
import {
  getStoredSession,
  getValidSession,
  onSessionChange,
  type AuthUser,
  type Session,
} from "@guru/shared/api/client";
import { deleteMyAccount, getMyProfile, resetMyData, type Profile } from "@guru/shared/api/profileService";

import { forgetGoogleAccount, getGoogleIdToken } from "@/lib/google-sign-in";
import { forgetThisPhone } from "@/lib/push";
import { clearSavedData } from "@/lib/query-cache";

/** The React Query key for the signed-in member's profile. */
export const PROFILE_KEY = ["profile", "me"] as const;

/**
 * - loading: a saved session is being checked (the splash stays up)
 * - signedOut: the welcome screens
 * - onboarding: signed in, the two questions not answered yet
 * - signedIn: the app
 */
export type AuthStatus = "loading" | "signedOut" | "onboarding" | "signedIn";

interface AuthValue {
  status: AuthStatus;
  user: AuthUser | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, pseudonym: string | undefined, language: string) => Promise<AuthUser>;
  /** Signs in (or up) with a Google account on the phone. False when the person closed Google's dialog. */
  signInWithGoogle: () => Promise<boolean>;
  signOut: () => Promise<void>;
  /** Onboarding saved: into the app. */
  finishOnboarding: (profile: Profile) => void;
  /** Deletes everything recorded and goes back to onboarding; the account stays. */
  startOver: () => Promise<void>;
  /** Deletes the account and all its data, then signs out. */
  deleteAccount: () => Promise<void>;
  /** Sets a new password from an emailed link and signs in; other sessions end. */
  resetPassword: (token: string, password: string) => Promise<void>;
  /** Reads the account again, after the email is confirmed. Signed out, nothing. */
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(getStoredSession);
  const [status, setStatus] = useState<AuthStatus>(() => (getStoredSession() ? "loading" : "signedOut"));
  // The latest check, so a sign-in can wait for the status it leads to.
  const pending = useRef<Promise<void>>(Promise.resolve());

  const settle = useCallback(
    (next: Session | null) => {
      pending.current = (async () => {
        if (!next) {
          // Nothing of theirs stays on the phone: not in memory, not saved.
          queryClient.clear();
          await clearSavedData();
          setSession(null);
          setStatus("signedOut");
          return;
        }
        setSession(next);
        try {
          const profile = await queryClient.fetchQuery({ queryKey: PROFILE_KEY, queryFn: getMyProfile, staleTime: 0 });
          setStatus(profile.onboarding_completed ? "signedIn" : "onboarding");
        } catch {
          // Offline, or the server is down: someone with a session gets into
          // the app, which says what it can't load (onboarding stays where it
          // is). A refused session is cleared by the client, and the listener
          // below signs them out.
          if (getStoredSession()) setStatus((current) => (current === "onboarding" ? current : "signedIn"));
        }
      })();
      return pending.current;
    },
    [queryClient],
  );

  useEffect(() => {
    const unsubscribe = onSessionChange((next) => void settle(next));
    // A saved session may have expired while the app was closed: renew it
    // first (or find it refused) before deciding where to go.
    if (getStoredSession()) {
      void getValidSession().then((valid) => {
        if (valid) void settle(valid);
      });
    }
    return unsubscribe;
  }, [settle]);

  const signIn = useCallback(async (email: string, password: string) => {
    await authService.signIn(email, password);
    // saveSession told the listener, which is now loading the profile.
    await pending.current;
  }, []);

  const signUp = useCallback(
    async (email: string, password: string, pseudonym: string | undefined, language: string) => {
      const created = await authService.signUp(email, password, pseudonym, language);
      await pending.current;
      return created.user;
    },
    [],
  );

  const signInWithGoogle = useCallback(async () => {
    const idToken = await getGoogleIdToken();
    if (!idToken) return false;
    await authService.signInWithGoogle(idToken);
    await pending.current;
    return true;
  }, []);

  const signOut = useCallback(async () => {
    // While the session still works: the API stops pushing to this phone.
    await forgetThisPhone();
    await Promise.all([authService.signOut(), forgetGoogleAccount()]);
    await pending.current;
  }, []);

  const finishOnboarding = useCallback(
    (profile: Profile) => {
      queryClient.setQueryData(PROFILE_KEY, profile);
      setStatus("signedIn");
    },
    [queryClient],
  );

  const startOver = useCallback(async () => {
    const profile = await resetMyData();
    // What was cached belongs to the old start: only the fresh profile stays.
    queryClient.clear();
    await clearSavedData();
    queryClient.setQueryData(PROFILE_KEY, profile);
    setStatus("onboarding");
  }, [queryClient]);

  const deleteAccount = useCallback(async () => {
    // The server removes the account with its phones; the session is then
    // cleared, and the listener signs out as for a sign-out.
    await deleteMyAccount();
    await forgetGoogleAccount();
    await pending.current;
  }, []);

  const resetPassword = useCallback(async (token: string, password: string) => {
    await authService.resetPassword(token, password);
    await pending.current;
  }, []);

  const refreshUser = useCallback(async () => {
    if (!getStoredSession()) return;
    try {
      await authService.refreshCurrentUser();
    } catch {
      // Offline: the account is read again at the next start.
    }
  }, []);

  const value = useMemo(
    () => ({
      status,
      user: session?.user ?? null,
      signIn,
      signUp,
      signInWithGoogle,
      signOut,
      finishOnboarding,
      startOver,
      deleteAccount,
      resetPassword,
      refreshUser,
    }),
    [
      status,
      session,
      signIn,
      signUp,
      signInWithGoogle,
      signOut,
      finishOnboarding,
      startOver,
      deleteAccount,
      resetPassword,
      refreshUser,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
}

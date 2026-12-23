import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getValidSession, onSessionChange } from "@/services/apiClient";
import {
  signIn as signInRequest,
  signInWithGoogle as signInWithGoogleRequest,
  signOut as signOutRequest,
  signUp as signUpRequest,
  type AuthUser,
} from "@/services/authService";

interface AuthContextValue {
  user: AuthUser | null;
  // True until the stored session has been checked (and renewed if needed).
  loading: boolean;
  isAdmin: boolean;
  isModerator: boolean;
  signIn: (email: string, password: string) => Promise<AuthUser>;
  signUp: (email: string, password: string, pseudonym?: string) => Promise<AuthUser>;
  signInWithGoogle: (credential: string) => Promise<AuthUser>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const unsubscribe = onSessionChange((session) => setUser(session?.user ?? null));
    getValidSession().then((session) => {
      if (!active) return;
      setUser(session?.user ?? null);
      setLoading(false);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const session = await signInRequest(email, password);
    setUser(session.user);
    return session.user;
  }, []);

  const signUp = useCallback(async (email: string, password: string, pseudonym?: string) => {
    const session = await signUpRequest(email, password, pseudonym);
    setUser(session.user);
    return session.user;
  }, []);

  const signInWithGoogle = useCallback(async (credential: string) => {
    const session = await signInWithGoogleRequest(credential);
    setUser(session.user);
    return session.user;
  }, []);

  const signOut = useCallback(async () => {
    await signOutRequest();
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(() => {
    const roles = user?.roles ?? [];
    return {
      user,
      loading,
      isAdmin: roles.includes("admin"),
      isModerator: roles.includes("admin") || roles.includes("moderator"),
      signIn,
      signUp,
      signInWithGoogle,
      signOut,
    };
  }, [user, loading, signIn, signUp, signInWithGoogle, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>");
  return context;
}

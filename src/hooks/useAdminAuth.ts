import { useState, useEffect } from "react";
import { onSessionChange } from "@/services/apiClient";
import { fetchCurrentUser } from "@guru/shared/api/authService";

interface AdminAuthState {
  isAdmin: boolean;
  isLoading: boolean;
  error: string | null;
}

/** True when the server says the signed-in user has the admin role. */
export const checkIsAdmin = async (): Promise<boolean> => {
  const user = await fetchCurrentUser();
  return !!user?.roles.includes("admin");
};

/**
 * Hook for server-side validated admin authentication.
 *
 * SECURITY: roles come from GET /auth/me on every check, never from the copy
 * of the user kept in localStorage. The admin API routes check again anyway.
 */
export function useAdminAuth(): AdminAuthState {
  const [state, setState] = useState<AdminAuthState>({
    isAdmin: false,
    isLoading: true,
    error: null,
  });

  useEffect(() => {
    let active = true;

    const checkAdminStatus = async () => {
      try {
        setState((prev) => ({ ...prev, isLoading: true, error: null }));
        const isAdmin = await checkIsAdmin();
        if (active) setState({ isAdmin, isLoading: false, error: null });
      } catch (error: unknown) {
        console.error("Admin auth check failed:", error);
        const message = error instanceof Error ? error.message : "Failed to verify admin status";
        if (active) setState({ isAdmin: false, isLoading: false, error: message });
      }
    };

    checkAdminStatus();

    // Re-check when someone signs in or out (in this tab or another one).
    const unsubscribe = onSessionChange(() => {
      checkAdminStatus();
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return state;
}

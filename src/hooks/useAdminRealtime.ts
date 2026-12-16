import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

/** How often admin screens refresh while their tab is visible. */
const ADMIN_POLL_MS = 15_000;

type AdminTable =
  | "ai_observability_logs"
  | "ai_interventions"
  | "profiles"
  | "check_ins"
  | "goals"
  | "journal_entries";

interface UseAdminRealtimeOptions {
  /** The tables a screen shows; kept to document what each refresh covers. */
  tables: AdminTable[];
  queryKeys: string[][];
}

/**
 * Keeps an admin screen current by refetching its queries every 15 s while
 * the tab is visible, and as soon as it becomes visible again.
 *
 * This replaced Supabase Realtime subscriptions (#6). Those also raised a
 * toast for each new AI error or intervention; the screens now show new rows
 * on the next refresh instead.
 */
export function useAdminRealtime({ queryKeys }: UseAdminRealtimeOptions) {
  const queryClient = useQueryClient();
  const keys = JSON.stringify(queryKeys);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      (JSON.parse(keys) as string[][]).forEach((queryKey) => {
        queryClient.invalidateQueries({ queryKey });
      });
    };
    const timer = setInterval(refresh, ADMIN_POLL_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [queryClient, keys]);
}

/**
 * Hook specifically for AI Analytics real-time updates
 */
export function useAIAnalyticsRealtime() {
  useAdminRealtime({
    tables: ["ai_observability_logs"],
    queryKeys: [["admin-ai-analytics-full"]],
  });
}

/**
 * Hook specifically for Error Logs real-time updates
 */
export function useErrorLogsRealtime() {
  useAdminRealtime({
    tables: ["ai_observability_logs"],
    queryKeys: [["admin-error-logs"]],
  });
}

/**
 * Hook specifically for Interventions real-time updates
 */
export function useInterventionsRealtime() {
  useAdminRealtime({
    tables: ["ai_observability_logs", "ai_interventions"],
    queryKeys: [["admin-intervention-logs"], ["admin-interventions-table"]],
  });
}

/**
 * Hook specifically for User Stats real-time updates
 */
export function useUserStatsRealtime() {
  useAdminRealtime({
    tables: ["profiles", "check_ins", "goals"],
    queryKeys: [["admin-user-stats"]],
  });
}

/**
 * Hook for main Admin Panel real-time updates
 */
export function useAdminPanelRealtime() {
  useAdminRealtime({
    tables: ["ai_observability_logs", "profiles", "check_ins", "goals", "journal_entries"],
    queryKeys: [
      ["admin-usage-stats"],
      ["admin-ai-metrics"],
      ["admin-intervention-stats"],
      ["admin-recent-errors"],
    ],
  });
}

// Which screens to refresh after a save that the server rewards or that
// changes the sober count (#13). The server awards XP and achievements in the
// same transaction as a check-in, journal entry or finished goal, and a
// relapse restarts the count; without these, Today, Progress and
// Achievements kept showing the old numbers until a reload.
import type { QueryClient } from "@tanstack/react-query";

/** XP, level, streak, achievements and the activity feed. */
export const EARNINGS_KEYS = ["profile", "profile-level", "achievements", "achievement-progress", "activity-feed"];

export function refreshEarnings(queryClient: QueryClient): void {
  for (const key of EARNINGS_KEYS) void queryClient.invalidateQueries({ queryKey: [key] });
}

/** After a relapse: the sober count everywhere, plus what reads relapses. */
export function refreshAfterRelapse(queryClient: QueryClient): void {
  refreshEarnings(queryClient);
  for (const key of ["dashboard", "relapses", "mood-patterns"]) void queryClient.invalidateQueries({ queryKey: [key] });
}

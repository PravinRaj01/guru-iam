// What Today shows, loaded in parallel and worked out from real rows only, as
// the web's useDashboardData does: a figure with no data is null, never made up.
import { useQuery } from "@tanstack/react-query";
import { addDays, isAfter, startOfDay, subDays } from "date-fns";

import { listGoalCompletions, listGoals } from "@guru/shared/api/goalsService";
import { getMyProfile } from "@guru/shared/api/profileService";
import { listCheckIns, listCopingUses, type CheckIn } from "@guru/shared/api/recoveryService";
import { dayKey } from "@guru/shared/logic/dates";

import { PROFILE_KEY } from "@/providers/auth-provider";

/** How far back the figures look. */
const RECENT_DAYS = 14;

/** Query keys Today reads, so a save elsewhere can refresh them. */
export const TODAY_KEYS = {
  checkIns: ["check-ins"] as const,
  goals: ["goals"] as const,
  completions: ["goal-completions"] as const,
  coping: ["coping-uses"] as const,
};

export function useToday(now = new Date()) {
  const today = startOfDay(now);
  const todayKey = dayKey(today);
  const since = subDays(today, RECENT_DAYS - 1);

  const profile = useQuery({ queryKey: PROFILE_KEY, queryFn: getMyProfile });
  const checkIns = useQuery({
    queryKey: [...TODAY_KEYS.checkIns, "since", dayKey(since)],
    queryFn: () => listCheckIns({ since: since.toISOString(), order: "desc" }),
  });
  const goals = useQuery({ queryKey: TODAY_KEYS.goals, queryFn: listGoals });
  const completions = useQuery({ queryKey: TODAY_KEYS.completions, queryFn: listGoalCompletions });
  const coping = useQuery({
    queryKey: [...TODAY_KEYS.coping, todayKey],
    queryFn: () => listCopingUses({ since: today.toISOString() }),
  });

  // --- check-ins -------------------------------------------------------------
  const rows: CheckIn[] = checkIns.data ?? [];
  const days = new Set(rows.map((c) => dayKey(new Date(c.created_at))));
  const last = rows[0];
  /** A streak still counts until the end of the day after the last check-in. */
  const streakAlive = !!last && !isAfter(subDays(today, 1), startOfDay(new Date(last.created_at)));

  // --- goals -----------------------------------------------------------------
  const active = (goals.data ?? []).filter((g) => !g.completed);
  const doneToday = new Set((completions.data ?? []).filter((c) => c.completion_date === todayKey).map((c) => c.goal_id));

  const queries = [profile, checkIns, goals, completions, coping];
  return {
    profile,
    checkIns,
    checkedInToday: days.has(todayKey),
    /** The last seven days, oldest first: whether each has a check-in. */
    last7: Array.from({ length: 7 }, (_, i) => days.has(dayKey(addDays(today, i - 6)))),
    streakAlive,
    lastMood: last?.mood ?? null,
    goals: goals.isSuccess && completions.isSuccess
      ? { active: active.length, next: active.find((g) => !doneToday.has(g.id)) ?? null }
      : null,
    planLoading: checkIns.isPending || goals.isPending || completions.isPending,
    copedToday: (coping.data?.length ?? 0) > 0,
    /** Some data is from the phone's saved copy because a refresh failed. */
    offline: queries.some((q) => q.isError && q.data !== undefined),
    refetchAll: () => Promise.all(queries.map((q) => q.refetch())),
  };
}

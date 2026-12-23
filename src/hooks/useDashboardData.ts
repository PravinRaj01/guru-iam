// Everything the Dashboard shows besides the profile (#126), loaded in parallel
// and worked out from real rows only: a card with no data gets null, never a
// made-up number.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { addDays, isAfter, startOfDay, startOfWeek, subDays } from "date-fns";
import { getMoodPatterns } from "@guru/shared/api/aiService";
import { listGoalCompletions, listGoals } from "@guru/shared/api/goalsService";
import { copingTodayKey } from "@/hooks/useCopingToday";
import { listCheckIns, listCopingUses, type CheckIn } from "@guru/shared/api/recoveryService";
import { listBiometricLogs } from "@guru/shared/api/wearablesService";
import { dayKey } from "@guru/shared/logic/dates";
import { moodScore } from "@guru/shared/logic/mood";

/** How far back the cards look; the week strip may ask for older weeks too. */
const RECENT_DAYS = 14;

export function useDashboardData(userId: string | undefined, weekStart: Date, now = new Date()) {
  const today = startOfDay(now);
  const todayKey = dayKey(today);
  const recentStart = subDays(today, RECENT_DAYS - 1);
  const since = isAfter(weekStart, recentStart) ? recentStart : weekStart;
  const enabled = !!userId;

  const checkIns = useQuery({
    queryKey: ["dashboard", userId, "check-ins", dayKey(since)],
    queryFn: () => listCheckIns({ since: since.toISOString(), order: "desc" }),
    enabled,
    // Going back a week widens the range: keep showing what's loaded meanwhile,
    // so the cards and the plan don't drop to skeletons.
    placeholderData: keepPreviousData,
  });
  const biometrics = useQuery({
    queryKey: ["dashboard", userId, "biometrics"],
    queryFn: () => listBiometricLogs({ since: subDays(today, 6).toISOString(), order: "asc" }),
    enabled,
  });
  const goals = useQuery({ queryKey: ["dashboard", userId, "goals"], queryFn: listGoals, enabled });
  const completions = useQuery({ queryKey: ["goal-completions", userId], queryFn: listGoalCompletions, enabled });
  // Shares its cache with the coping page, which records a finished exercise (#148).
  const copingToday = useQuery({
    queryKey: copingTodayKey(userId, now),
    queryFn: () => listCopingUses({ since: today.toISOString() }),
    enabled,
  });
  const patterns = useQuery({ queryKey: ["mood-patterns", userId], queryFn: getMoodPatterns, enabled, retry: false });

  // --- check-ins -----------------------------------------------------------
  const rows: CheckIn[] = checkIns.data ?? [];
  const byDay = new Map<string, CheckIn>();
  for (const c of rows) {
    const key = dayKey(new Date(c.created_at));
    if (!byDay.has(key)) byDay.set(key, c); // newest first, so the latest of the day wins
  }
  const weekDays = rows.map((c) => ({ date: dayKey(new Date(c.created_at)), mood: c.mood }));
  const checkedInToday = byDay.has(todayKey);
  const last7 = Array.from({ length: 7 }, (_, i) => byDay.has(dayKey(addDays(today, i - 6))));
  const recent = rows.filter((c) => !isAfter(recentStart, new Date(c.created_at)));
  const moodPoints = recent
    .slice(0, 7)
    .reverse()
    .map((c) => moodScore(c.mood))
    .filter((s): s is number => s !== null);
  const lastCheckIn = rows[0];
  /** A streak still counts until the end of the day after the last check-in. */
  const streakAlive = !!lastCheckIn && !isAfter(subDays(today, 1), startOfDay(new Date(lastCheckIn.created_at)));

  // --- wearables -----------------------------------------------------------
  const logs = biometrics.data ?? [];
  const sleep = logs.map((l) => l.sleep_hours).filter((v): v is number => typeof v === "number");
  const heart = logs.map((l) => l.heart_rate).filter((v): v is number => typeof v === "number");

  // --- goals ---------------------------------------------------------------
  const active = (goals.data ?? []).filter((g) => !g.completed);
  const doneToday = new Set(
    (completions.data ?? []).filter((c) => c.completion_date === todayKey).map((c) => c.goal_id),
  );
  const activeDoneToday = active.filter((g) => doneToday.has(g.id)).length;
  const nextGoal = active.find((g) => !doneToday.has(g.id)) ?? null;

  return {
    loading: {
      checkIns: checkIns.isLoading,
      biometrics: biometrics.isLoading,
      goals: goals.isLoading || completions.isLoading,
      patterns: patterns.isLoading,
    },
    checkInsLoaded: checkIns.isSuccess,
    weekDays,
    byDay,
    checkedInToday,
    last7,
    streakAlive,
    lastMood: lastCheckIn?.mood ?? null,
    moodPoints,
    sleep: sleep.length ? { average: sleep.reduce((a, b) => a + b, 0) / sleep.length, points: sleep } : null,
    heart: heart.length ? { latest: heart[heart.length - 1], points: heart } : null,
    goals: goals.isSuccess ? { active: active.length, doneToday: activeDoneToday, next: nextGoal } : null,
    copedToday: (copingToday.data?.length ?? 0) > 0,
    patterns: patterns.data && patterns.data.totalCheckIns ? patterns.data : null,
  };
}

/** The Monday of the current week, as the week strip starts. */
export const thisWeekStart = (now = new Date()) => startOfWeek(now, { weekStartsOn: 1 });

// Reading the achievement catalogue for the Achievements page (#128): which
// rule each one has, how close the user is, and the XP level maths.
import type { Achievement, AchievementProgress } from "../api/goalsService";

/** The rules the server awards on, all "at least N" (backend services/achievements.py). */
export type RuleKey = keyof AchievementProgress;
const RULES: readonly RuleKey[] = ["check_ins", "completed_goals", "journal_entries", "days_sober", "streak"];

export interface Rule {
  key: RuleKey;
  target: number;
}

/** The one known rule of an achievement, or null if the server wouldn't award it either. */
export function ruleOf(requirements: Record<string, unknown>): Rule | null {
  const entries = Object.entries(requirements);
  if (entries.length !== 1) return null;
  const [key, target] = entries[0];
  return RULES.includes(key as RuleKey) && typeof target === "number" ? { key: key as RuleKey, target } : null;
}

/** How far along a locked achievement is, 0 to 1; null when there's no known rule or no totals. */
export function progressOf(
  achievement: Achievement,
  totals: AchievementProgress | undefined,
): { current: number; target: number } | null {
  const rule = ruleOf(achievement.requirements);
  if (!rule || !totals) return null;
  return { current: Math.min(totals[rule.key], rule.target), target: rule.target };
}

/** The locked achievement closest to done: the next thing to aim for. */
export function nextUp(
  achievements: readonly Achievement[],
  totals: AchievementProgress | undefined,
): Achievement | undefined {
  let best: { a: Achievement; ratio: number } | undefined;
  for (const a of achievements) {
    if (a.earned_at) continue;
    const p = progressOf(a, totals);
    if (!p) continue;
    const ratio = p.current / p.target;
    if (!best || ratio > best.ratio) best = { a, ratio };
  }
  return best?.a;
}

/** Total XP needed to reach a level: the sum of n × 100 for n = 2..level (as useLevelUp). */
export const xpForLevel = (level: number) => {
  let total = 0;
  for (let n = 2; n <= level; n++) total += n * 100;
  return total;
};

/** XP into the current level and the size of the step to the next one. */
export function levelProgress(xp: number, level: number) {
  const step = (level + 1) * 100;
  const into = Math.max(0, Math.min(step, xp - xpForLevel(level)));
  return { into, step, toNext: step - into };
}

/** The level a total of XP has reached (as the server's levels: 200 XP to level 2, 300 more to 3, …). */
export function levelForXp(xp: number) {
  let level = 1;
  while (xp >= xpForLevel(level + 1)) level++;
  return level;
}

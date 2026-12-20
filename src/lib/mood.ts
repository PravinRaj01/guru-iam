/**
 * A check-in mood on a 1–5 scale (5 = Great, 1 = Difficult), the same scores
 * as the backend's `mood_score`. The check-in page saves moods capitalised
 * ("Great"), so the lookup ignores case. `bad` and `crisis` are older names for
 * the lowest mood. Returns null for anything else, so a chart leaves a gap
 * instead of plotting a made-up value.
 */
const MOOD_SCORES: Record<string, number> = {
  great: 5,
  good: 4,
  okay: 3,
  struggling: 2,
  difficult: 1,
  bad: 1,
  crisis: 1,
};

export const moodScore = (mood: string | null | undefined): number | null =>
  MOOD_SCORES[(mood ?? "").trim().toLowerCase()] ?? null;

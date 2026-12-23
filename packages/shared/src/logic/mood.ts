import type { TranslationKey } from "../i18n";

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

export interface MoodInfo {
  /** The value the check-in page saves. */
  value: "Great" | "Good" | "Okay" | "Struggling" | "Difficult";
  score: number;
  emoji: string;
  labelKey: TranslationKey;
  /** Background utility for a dot or swatch in the mood's --mood-* colour. */
  dotClass: string;
}

/**
 * The five moods, best first (DESIGN_PLAN.md §4). A mood always shows its emoji
 * and label next to its colour, so colour is never the only cue.
 */
export const MOODS: readonly MoodInfo[] = [
  { value: "Great", score: 5, emoji: "😊", labelKey: "checkIn.mood.great", dotClass: "bg-mood-great" },
  { value: "Good", score: 4, emoji: "🙂", labelKey: "checkIn.mood.good", dotClass: "bg-mood-good" },
  { value: "Okay", score: 3, emoji: "😐", labelKey: "checkIn.mood.okay", dotClass: "bg-mood-okay" },
  { value: "Struggling", score: 2, emoji: "😔", labelKey: "checkIn.mood.struggling", dotClass: "bg-mood-struggling" },
  { value: "Difficult", score: 1, emoji: "😢", labelKey: "checkIn.mood.difficult", dotClass: "bg-mood-difficult" },
];

/** The mood for a stored value, with the same matching as moodScore; undefined if unknown. */
export const moodFor = (mood: string | null | undefined): MoodInfo | undefined => {
  const score = moodScore(mood);
  return score === null ? undefined : MOODS.find((m) => m.score === score);
};

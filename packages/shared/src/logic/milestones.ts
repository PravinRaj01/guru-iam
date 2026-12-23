// The sobriety milestones, in days, and where a member stands against them.
import type { TranslationKey } from "../i18n";

export const MILESTONES: readonly { days: number; labelKey: TranslationKey }[] = [
  { days: 1, labelKey: "milestones.1day" },
  { days: 7, labelKey: "milestones.1week" },
  { days: 30, labelKey: "milestones.1month" },
  { days: 90, labelKey: "milestones.90days" },
  { days: 180, labelKey: "milestones.6months" },
  { days: 365, labelKey: "milestones.1year" },
];

/** The next milestone after `days`, with the last one reached (0 before the first), or null after a year. */
export function nextMilestone(days: number) {
  const index = MILESTONES.findIndex((m) => m.days > days);
  if (index === -1) return null;
  return { ...MILESTONES[index], from: index === 0 ? 0 : MILESTONES[index - 1].days };
}

export const isMilestone = (days: number) => MILESTONES.some((m) => m.days === days);

// A shared milestone post names its days in the member's language: "30 days sober!",
// "30 hari bebas!" or "30 நாட்கள் நிதானம்!" (community.share.default).
const POST_DAYS = /(\d+)\s*(?:days?|hari|நாட்கள்|நாள்)/i;

/** The days a milestone post names, or 0 when it names none. */
export function daysInPost(text: string): number {
  const match = text.match(POST_DAYS);
  return match ? parseInt(match[1], 10) : 0;
}

import type { TranslationKey } from "../i18n";

export type Tone = "positive" | "neutral" | "negative";

export const TONES: readonly Tone[] = ["positive", "neutral", "negative"];

/** The tone a stored sentiment label stands for; anything unknown reads as neutral. */
export const toneOf = (label: string): Tone => {
  const value = label.toLowerCase();
  return value === "positive" || value === "negative" ? value : "neutral";
};

export const TONE_KEYS: Record<Tone, TranslationKey> = {
  positive: "journal.tone.positive",
  neutral: "journal.tone.neutral",
  negative: "journal.tone.negative",
};

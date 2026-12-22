import { en, type TranslationKey } from "./en";
import { ms } from "./ms";
import { ta } from "./ta";

export type Language = "en" | "ms" | "ta";

export const translations: Record<Language, Record<TranslationKey, string>> = {
  en,
  ms,
  ta,
};

export const languageNames: Record<Language, string> = {
  en: "English",
  ms: "Bahasa Melayu",
  ta: "தமிழ்",
};

export type { TranslationKey };

/** Puts values into a translated string: fill("Step {current} of {total}", { current: 1, total: 3 }). */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}

/** The locale used for dates and numbers in each app language. */
export const dateLocales: Record<Language, string> = {
  en: "en-GB",
  ms: "ms-MY",
  ta: "ta-IN",
};

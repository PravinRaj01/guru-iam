// English, Malay or Tamil from @guru/shared/i18n, the same words as the web.
// The first guess is the phone's language; a choice in Settings is saved on
// the phone. (Saving it to the profile too comes with sign-in in M2.)
import { getLocales } from "expo-localization";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { translations, type Language, type TranslationKey } from "@guru/shared/i18n";

import { deviceStorage } from "@/lib/storage";

/** The same key as the web's. */
export const LANGUAGE_KEY = "preferred_language";

const isLanguage = (value: unknown): value is Language => value === "en" || value === "ms" || value === "ta";

/** The saved choice, else the first of the phone's languages Guru has, else English. */
export function initialLanguage(): Language {
  const stored = deviceStorage.getItem(LANGUAGE_KEY);
  if (isLanguage(stored)) return stored;
  for (const locale of getLocales()) {
    if (isLanguage(locale.languageCode)) return locale.languageCode;
  }
  return "en";
}

interface LanguageValue {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: TranslationKey) => string;
}

const LanguageContext = createContext<LanguageValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(initialLanguage);

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    deviceStorage.setItem(LANGUAGE_KEY, next);
  }, []);

  const t = useCallback(
    (key: TranslationKey) => translations[language][key] || translations.en[key] || key,
    [language],
  );

  const value = useMemo(() => ({ language, setLanguage, t }), [language, setLanguage, t]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageValue {
  const value = useContext(LanguageContext);
  if (!value) throw new Error("useLanguage must be used inside <LanguageProvider>");
  return value;
}

import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import { translations, type Language, type TranslationKey } from "@guru/shared/i18n";
import { auth } from "@guru/shared/api/authService";
import { getMyProfile, updateMyProfile } from "@guru/shared/api/profileService";

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: TranslationKey) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => {
    const stored = localStorage.getItem("preferred_language");
    return (stored === "en" || stored === "ms" || stored === "ta") ? stored : "en";
  });

  // Sync from profile on mount
  useEffect(() => {
    const syncFromProfile = async () => {
      const { data: { user } } = await auth.getUser();
      if (!user) return;

      const data = await getMyProfile().catch(() => null);

      if (data?.preferred_language && ["en", "ms", "ta"].includes(data.preferred_language)) {
        const lang = data.preferred_language as Language;
        setLanguageState(lang);
        localStorage.setItem("preferred_language", lang);
      }
    };

    syncFromProfile();
  }, []);

  const setLanguage = useCallback(async (lang: Language) => {
    setLanguageState(lang);
    localStorage.setItem("preferred_language", lang);

    // Sync to profile
    const { data: { user } } = await auth.getUser();
    if (user) {
      await updateMyProfile({ preferred_language: lang }).catch(() => undefined);
    }
  }, []);

  const t = useCallback((key: TranslationKey): string => {
    return translations[language]?.[key] || translations.en[key] || key;
  }, [language]);

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

/**
 * t() for the shared ui primitives (dialog, sheet), which also render outside
 * the provider in some tests: there it falls back to English instead of
 * throwing (#179).
 */
export function useOptionalT(): (key: TranslationKey) => string {
  const context = useContext(LanguageContext);
  return context?.t ?? ((key) => translations.en[key] || key);
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error("useLanguage must be used within a LanguageProvider");
  }
  return context;
}

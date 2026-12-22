// The top of every page outside the app (sign-in, onboarding, install, privacy,
// terms): the wordmark, then the language, so a member can read these pages in
// Malay or Tamil before they have an account.
import type { ReactNode } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { languageNames, type Language } from "@/i18n";
import { cn } from "@/lib/utils";
import { Wordmark } from "./Wordmark";

const SHORT: Record<Language, string> = { en: "EN", ms: "BM", ta: "தமிழ்" };

export function LanguageSwitch() {
  const { t, language, setLanguage } = useLanguage();
  return (
    <div role="radiogroup" aria-label={t("settings.language")} className="flex items-center rounded-full border bg-card p-0.5 shadow-soft">
      {(Object.keys(SHORT) as Language[]).map((lang) => {
        const selected = language === lang;
        return (
          <button
            key={lang}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={languageNames[lang]}
            lang={lang}
            onClick={() => setLanguage(lang)}
            className={cn(
              "min-h-8 rounded-full px-2.5 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
              selected ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {SHORT[lang]}
          </button>
        );
      })}
    </div>
  );
}

export function PublicHeader({ home = "/auth", children }: { home?: string; children?: ReactNode }) {
  return (
    <header className="flex items-center justify-between gap-3">
      <Wordmark to={home} />
      <div className="flex items-center gap-3">
        {children}
        <LanguageSwitch />
      </div>
    </header>
  );
}

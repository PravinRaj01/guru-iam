// The top of every page outside the app (sign-in, onboarding, install, privacy,
// terms): the wordmark, then the language, so a member can read these pages in
// Malay or Tamil before they have an account, and light or dark.
import type { ReactNode } from "react";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { languageNames, type Language } from "@guru/shared/i18n";
import { cn } from "@/lib/utils";
import { Wordmark } from "./Wordmark";

const SHORT: Record<Language, string> = { en: "EN", ms: "BM", ta: "தமிழ்" };

// Inside the centred bar the switches drop their own border: the bar has one.
const pill = (bare?: boolean) =>
  cn("flex items-center rounded-full p-0.5", bare ? "bg-muted/60" : "border bg-card shadow-soft");

export function LanguageSwitch({ bare }: { bare?: boolean }) {
  const { t, language, setLanguage } = useLanguage();
  return (
    <div role="radiogroup" aria-label={t("settings.language")} className={pill(bare)}>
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

const MODES = [
  { id: "light", icon: Sun, label: "settings.mode.light" },
  { id: "dark", icon: Moon, label: "settings.mode.dark" },
] as const;

/** Light or dark, the same choice as Settings > Appearance, saved on this device. */
export function ThemeSwitch({ bare }: { bare?: boolean }) {
  const { t } = useLanguage();
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <div role="radiogroup" aria-label={t("settings.mode")} className={pill(bare)}>
      {MODES.map(({ id, icon: Icon, label }) => {
        const selected = resolvedTheme === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={t(label)}
            onClick={() => setTheme(id)}
            className={cn(
              "flex min-h-8 min-w-8 items-center justify-center rounded-full transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
              selected ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="h-4 w-4" aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

export function PublicHeader({
  home = "/auth",
  centered,
  children,
}: {
  home?: string;
  /** One bar in the middle of the top, as on the landing page. */
  centered?: boolean;
  children?: ReactNode;
}) {
  if (centered) {
    return (
      <header className="mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-2 rounded-full border bg-card/85 py-1 pl-3 pr-1 shadow-soft backdrop-blur-md sm:gap-3">
        <Wordmark to={home} />
        {children}
        <LanguageSwitch bare />
        <ThemeSwitch bare />
      </header>
    );
  }
  return (
    <header className="flex items-center justify-between gap-3">
      <Wordmark to={home} />
      <div className="flex items-center gap-3">
        {children}
        <LanguageSwitch />
        <ThemeSwitch />
      </div>
    </header>
  );
}

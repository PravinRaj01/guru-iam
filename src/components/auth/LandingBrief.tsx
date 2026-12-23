// The left column of the landing page on a desktop, before the form (#209):
// what the story on the right holds, which part is in view, and two ways to
// skip ahead. Reaching the end of the story opens the form in its place.
import { Check } from "lucide-react";
import { CHAPTERS, scrollBehavior } from "@/components/auth/storyProgress";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { fill } from "@/i18n";
import { cn } from "@/lib/utils";

export function LandingBrief({
  passed,
  onChoose,
}: {
  passed: number;
  onChoose: (mode: "signin" | "signup") => void;
}) {
  const { t } = useLanguage();
  const total = CHAPTERS.length;
  // The chapter in view is the last one past the reading line.
  const current = Math.min(passed, total);

  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: scrollBehavior(), block: "center" });

  return (
    <section
      aria-labelledby="brief-title"
      className="w-full max-w-md rounded-xl border bg-card p-6 text-card-foreground shadow-soft motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300 sm:p-8"
    >
      <h1 id="brief-title" tabIndex={-1} className="text-title font-semibold tracking-tight outline-hidden">
        {t("landing.brief.title")}
      </h1>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t("landing.brief.hint")}</p>

      {/* Goal-gradient: how far through the story they are. */}
      <div className="mt-6 flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span className="font-medium uppercase tracking-wide">{t("landing.brief.chapters")}</span>
        <span aria-hidden={current === 0} className={cn("tabular-nums", current === 0 && "invisible")}>
          {fill(t("landing.brief.progress"), { current, total })}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none"
          style={{ width: `${(current / total) * 100}%` }}
        />
      </div>

      <nav aria-label={t("landing.brief.chapters")} className="mt-4">
        <ol className="space-y-1">
          {CHAPTERS.map(({ id, title }, index) => {
            const done = index + 1 < current;
            const active = index + 1 === current;
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => goTo(id)}
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "flex min-h-10 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "bg-accent font-medium text-foreground" : "text-muted-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums",
                      done && "border-primary bg-primary text-primary-foreground",
                      active && "border-primary text-primary",
                    )}
                  >
                    {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : index + 1}
                  </span>
                  {t(title)}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="mt-6 grid grid-cols-2 gap-3 border-t pt-5">
        <Button type="button" variant="outline" className="h-auto min-h-11 whitespace-normal" onClick={() => onChoose("signin")}>
          {t("auth.signIn")}
        </Button>
        <Button type="button" className="h-auto min-h-11 whitespace-normal" onClick={() => onChoose("signup")}>
          {t("landing.startButton")}
        </Button>
      </div>
    </section>
  );
}

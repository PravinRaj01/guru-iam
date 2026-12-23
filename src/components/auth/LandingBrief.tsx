// The left column of the landing page on a desktop, before the form (#209,
// #213): what the story on the right holds, which part is in view, and two
// ways to skip ahead. Reaching the end of the story opens the form in its place.
import { ArrowRight, Check, ShieldCheck } from "lucide-react";
import { CHAPTERS, scrollBehavior } from "@/components/auth/storyProgress";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { fill } from "@guru/shared/i18n";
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
      className="w-full max-w-md rounded-2xl border bg-card p-6 text-card-foreground shadow-raised motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300 sm:p-7"
    >
      <div className="flex items-start gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand/10">
          <img src="/logos/logo.webp" alt="" className="h-8 w-8" decoding="async" />
        </span>
        <div className="min-w-0">
          <h1 id="brief-title" tabIndex={-1} className="text-title font-semibold tracking-tight outline-hidden">
            {t("landing.brief.title")}
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t("landing.brief.hint")}</p>
        </div>
      </div>

      {/* Goal-gradient: one segment per part of the story, filled in its colour. */}
      <div className="mt-6 flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span className="font-semibold uppercase tracking-wide">{t("landing.brief.chapters")}</span>
        <span aria-hidden={current === 0} className={cn("tabular-nums", current === 0 && "invisible")}>
          {fill(t("landing.brief.progress"), { current, total })}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-6 gap-1" aria-hidden>
        {CHAPTERS.map(({ id, bar }, index) => (
          <span
            key={id}
            className={cn(
              "h-1.5 rounded-full transition-colors duration-300 motion-reduce:transition-none",
              index < current ? bar : "bg-muted",
            )}
          />
        ))}
      </div>

      <nav aria-label={t("landing.brief.chapters")} className="mt-4">
        <ol className="space-y-0.5">
          {CHAPTERS.map(({ id, title, icon: Icon, tone }, index) => {
            const done = index + 1 < current;
            const active = index + 1 === current;
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => goTo(id)}
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "relative flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "bg-accent font-semibold text-foreground" : done ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {/* The one in view gets a bar on its left edge. */}
                  {active && <span aria-hidden className="absolute inset-y-2 left-0 w-1 rounded-full bg-primary" />}
                  <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", tone)}>
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">{t(title)}</span>
                  {done && <Check className="h-4 w-4 shrink-0 text-success" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="mt-6 space-y-2.5 border-t pt-5">
        <Button type="button" className="h-auto min-h-11 w-full gap-2 whitespace-normal" onClick={() => onChoose("signup")}>
          {t("landing.startButton")}
          <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
        </Button>
        <Button type="button" variant="outline" className="h-auto min-h-11 w-full whitespace-normal" onClick={() => onChoose("signin")}>
          {t("auth.signIn")}
        </Button>
        <p className="flex items-start justify-center gap-1.5 pt-1 text-center text-xs text-muted-foreground">
          <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
          {t("landing.brief.trust")}
        </p>
      </div>
    </section>
  );
}

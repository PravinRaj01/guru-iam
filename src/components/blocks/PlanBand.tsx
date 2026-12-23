// Today's plan on the Dashboard (DESIGN_PLAN.md §6): a few steps, "N of 3 done"
// and a bar, on the dark band so it stands apart from the cards around it.
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ArrowRight, Check, Circle } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { fill } from "@guru/shared/i18n";
import { cn } from "@/lib/utils";
import { ProgressBar } from "./ProgressBar";

export interface PlanStep {
  id: string;
  /** What to do, such as "Check in". */
  label: string;
  done: boolean;
  /** Where the step is done; a done step stays a plain line. */
  to?: string;
}

interface PlanBandProps {
  steps: PlanStep[];
  title?: ReactNode;
  className?: string;
}

function StepBody({ step }: { step: PlanStep }) {
  const { t } = useLanguage();
  return (
    <>
      {step.done ? (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-band">
          <Check className="h-4 w-4" aria-hidden />
        </span>
      ) : (
        <Circle className="h-6 w-6 shrink-0 text-band-muted-foreground" aria-hidden />
      )}
      <span className={cn("min-w-0 flex-1", step.done && "text-band-muted-foreground")}>
        {step.label}
        {step.done && <span className="sr-only"> ({t("blocks.done")})</span>}
      </span>
      {!step.done && step.to && <ArrowRight className="h-4 w-4 shrink-0 text-band-muted-foreground" aria-hidden />}
    </>
  );
}

export function PlanBand({ steps, title, className }: PlanBandProps) {
  const { t } = useLanguage();
  const done = steps.filter((s) => s.done).length;
  const total = steps.length;
  const progress = fill(t("blocks.planProgress"), { done, total });
  const allDone = total > 0 && done === total;
  const row = "flex min-h-11 items-center gap-3 rounded-md border border-band-foreground/10 px-3 py-2 text-sm";

  return (
    <section aria-label={typeof title === "string" ? title : t("blocks.planTitle")} className={cn("rounded-lg bg-band p-4 text-band-foreground shadow-raised sm:p-5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-heading font-semibold">{title ?? t("blocks.planTitle")}</h2>
        <p className="text-sm text-band-muted-foreground">{allDone ? t("blocks.planAllDone") : progress}</p>
      </div>
      <ProgressBar
        value={done}
        max={total}
        label={progress}
        className="mt-3"
        trackClassName="bg-band-foreground/15"
        fillClassName="bg-brand"
      />
      <ol className="mt-4 grid gap-2 sm:grid-cols-3">
        {steps.map((step) => (
          <li key={step.id}>
            {step.to && !step.done ? (
              <Link
                to={step.to}
                className={cn(
                  row,
                  "transition-colors hover:bg-band-foreground/5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand",
                )}
              >
                <StepBody step={step} />
              </Link>
            ) : (
              <div className={row}>
                <StepBody step={step} />
              </div>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

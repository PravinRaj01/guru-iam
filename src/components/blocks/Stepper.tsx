// "Step N of M" and a bar, for any flow with more than one step (goal-gradient,
// DESIGN_PLAN.md §6): onboarding, check-in, Google Health connect.
import type { ReactNode } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { fill } from "@guru/shared/i18n";
import { cn } from "@/lib/utils";
import { ProgressBar } from "./ProgressBar";

interface StepperProps {
  /** The step shown now, counted from 1. */
  current: number;
  total: number;
  /** The current step's name, such as "Your mood". */
  label?: ReactNode;
  className?: string;
}

export function Stepper({ current, total, label, className }: StepperProps) {
  const { t } = useLanguage();
  const step = Math.min(Math.max(Math.round(current), 1), Math.max(total, 1));
  const stepText = fill(t("blocks.stepOf"), { current: step, total });
  return (
    <div className={cn("space-y-2", className)}>
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="font-medium text-brand">{stepText}</span>
        {label && <span className="text-muted-foreground">{label}</span>}
      </p>
      <ProgressBar value={step} max={total} label={stepText} />
    </div>
  );
}

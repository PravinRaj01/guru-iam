// The thin bar Stepper and PlanBand share. It is a progressbar for screen
// readers, which read `label` rather than a bare percentage.
import { cn } from "@/lib/utils";

interface ProgressBarProps {
  value: number;
  max: number;
  /** Read out instead of the number, such as "Step 2 of 3". */
  label: string;
  className?: string;
  trackClassName?: string;
  fillClassName?: string;
}

export function ProgressBar({ value, max, label, className, trackClassName = "bg-muted", fillClassName = "bg-primary" }: ProgressBarProps) {
  const clamped = Math.min(Math.max(value, 0), max);
  const percent = max > 0 ? (clamped / max) * 100 : 0;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={clamped}
      aria-valuetext={label}
      aria-label={label}
      className={cn("h-1.5 w-full overflow-hidden rounded-full", trackClassName, className)}
    >
      <div className={cn("h-full rounded-full transition-[width] duration-300", fillClassName)} style={{ width: `${percent}%` }} />
    </div>
  );
}

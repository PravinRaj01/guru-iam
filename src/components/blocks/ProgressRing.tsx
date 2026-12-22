// A ring that fills as something nears done (goal-gradient, DESIGN_PLAN.md
// §6), with the percentage in the middle. Goals use it; Progress can too.
import { cn } from "@/lib/utils";

interface ProgressRingProps {
  /** 0 to 100. */
  percent: number;
  /** Read out instead of the bare number, such as "40% done". */
  label: string;
  size?: number;
  /** Stroke colour class for the filled arc, such as "stroke-success". */
  arcClassName?: string;
  className?: string;
}

export function ProgressRing({ percent, label, size = 56, arcClassName = "stroke-success", className }: ProgressRingProps) {
  const clamped = Math.min(Math.max(percent, 0), 100);
  const stroke = 5;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      aria-label={label}
      className={cn("relative shrink-0", className)}
      style={{ width: size, height: size }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="-rotate-90" width={size} height={size} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-muted" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped / 100)}
          className={cn("transition-[stroke-dashoffset] duration-500", arcClassName)}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-xs font-semibold tabular-nums" aria-hidden>
        {Math.round(clamped)}%
      </span>
    </div>
  );
}

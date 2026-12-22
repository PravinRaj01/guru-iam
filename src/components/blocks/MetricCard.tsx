// One number on the Dashboard, Progress, Wearables and admin (DESIGN_PLAN.md
// §6): icon, label, big value and unit, a small trend, a link to the page with
// the detail, and an empty state that says how to fill it.
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ArrowUpRight, type LucideIcon } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { fill } from "@/i18n";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { BlockActionButton, type BlockAction } from "./EmptyState";

export type MetricTrend =
  /** Values over time, oldest first; drawn as a line in the brand colour. */
  | {
      kind: "sparkline";
      points: number[];
      /** How a value is read out, such as a mood score as "Good"; plain numbers otherwise. */
      format?: (value: number) => string;
    }
  /** One dot a day, oldest first: filled when the day counts (a check-in, a goal met). */
  | { kind: "dots"; days: boolean[] };

interface MetricCardProps {
  icon: LucideIcon;
  label: string;
  /** null or undefined shows the empty state. */
  value?: ReactNode;
  unit?: string;
  /** A short line under the value, such as "Best: 21 days". */
  caption?: ReactNode;
  trend?: MetricTrend;
  /** The page with the detail. */
  to?: string;
  /** What to show without a value: what's missing, and the action that fills it. */
  empty?: { message: ReactNode; action?: BlockAction };
  /** While the data loads: a skeleton instead of the empty state. */
  loading?: boolean;
  className?: string;
}

function Sparkline({ points, format = String }: { points: number[]; format?: (value: number) => string }) {
  const { t } = useLanguage();
  if (points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  // 2 px of room top and bottom so the 2 px line isn't clipped.
  const coords = points.map((p, i) => `${(i / (points.length - 1)) * 100},${30 - ((p - min) / span) * 28}`).join(" ");
  const label = fill(t("blocks.trend"), { first: format(points[0]), last: format(points[points.length - 1]) });
  return (
    <svg role="img" aria-label={label} viewBox="0 0 100 32" preserveAspectRatio="none" className="h-8 w-full overflow-visible">
      <polyline
        points={coords}
        fill="none"
        stroke="var(--color-brand)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Dots({ days }: { days: boolean[] }) {
  const { t } = useLanguage();
  const count = days.filter(Boolean).length;
  return (
    <div role="img" aria-label={fill(t("blocks.daysOf"), { count, total: days.length })} className="flex h-8 items-center gap-1.5">
      {days.map((on, i) => (
        <span
          key={i}
          className={cn("h-2.5 w-2.5 rounded-full", on ? "bg-brand" : "border border-muted-foreground")}
        />
      ))}
    </div>
  );
}

export function MetricCard({ icon: Icon, label, value, unit, caption, trend, to, empty, loading = false, className }: MetricCardProps) {
  const { t } = useLanguage();
  const hasValue = value !== null && value !== undefined;
  // Numbers get the big size; words ("Steady", "நிலையானது") a smaller one that can wrap.
  const numeric = typeof value === "number" || (typeof value === "string" && /^[\d\s.,/:%-]+$/.test(value));

  return (
    <div className={cn("flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground shadow-soft", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent text-brand">
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        {to && (
          <Link
            to={to}
            aria-label={`${label}: ${t("blocks.seeDetails")}`}
            className="-my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowUpRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
      </div>
      {/* The label has the card's full width, so long words (Tamil) wrap between words. */}
      <h3 className="-mt-1 text-sm font-medium leading-snug text-muted-foreground wrap-break-word">{label}</h3>

      {loading ? (
        <div role="status" className="space-y-2">
          <span className="sr-only">{t("common.loading")}</span>
          <Skeleton className="h-9 w-24" aria-hidden />
          <Skeleton className="h-3 w-32" aria-hidden />
        </div>
      ) : hasValue ? (
        <>
          <div>
            <p className="flex flex-wrap items-baseline gap-x-1.5">
              <span
                className={cn(
                  "min-w-0 font-semibold tracking-tight wrap-break-word",
                  numeric ? "text-3xl tabular-nums" : "text-lg sm:text-xl",
                )}
              >
                {value}
              </span>
              {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
            </p>
            {caption && <p className="mt-1 text-caption text-muted-foreground">{caption}</p>}
          </div>
          {trend?.kind === "sparkline" && <Sparkline points={trend.points} format={trend.format} />}
          {trend?.kind === "dots" && <Dots days={trend.days} />}
        </>
      ) : (
        <div className="flex flex-1 flex-col items-start justify-between gap-3">
          <p className="text-sm text-muted-foreground">{empty?.message ?? "—"}</p>
          {empty?.action && <BlockActionButton action={empty.action} variant="outline" />}
        </div>
      )}
    </div>
  );
}

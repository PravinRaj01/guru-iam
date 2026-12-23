// One number on the Dashboard, Progress, Wearables and admin (DESIGN_PLAN.md
// §6): icon, label, big value and unit, a small trend, a link to the page with
// the detail, and an empty state that says how to fill it.
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ArrowUpRight, type LucideIcon } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { fill } from "@guru/shared/i18n";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { BlockActionButton, type BlockAction } from "./EmptyState";

/**
 * The card's accent, from the theme tokens, so a grid of cards isn't all one
 * colour (#151). It tints the icon, the corner wash and the trend.
 */
export type MetricTone = "teal" | "amber" | "green" | "rose" | "violet" | "blue" | "coral";

const TONES: Record<MetricTone, { chip: string; wash: string; ink: string; dot: string }> = {
  teal: { chip: "bg-accent text-brand", wash: "from-brand/10", ink: "var(--color-brand)", dot: "bg-brand" },
  amber: { chip: "bg-warning/20 text-warning-strong", wash: "from-warning/15", ink: "var(--color-warning-strong)", dot: "bg-warning-strong" },
  green: { chip: "bg-success/15 text-success", wash: "from-success/10", ink: "var(--color-success)", dot: "bg-success" },
  rose: { chip: "bg-chart-4/20 text-chart-4", wash: "from-chart-4/15", ink: "var(--color-chart-4)", dot: "bg-chart-4" },
  violet: { chip: "bg-chart-5/15 text-chart-5", wash: "from-chart-5/10", ink: "var(--color-chart-5)", dot: "bg-chart-5" },
  blue: { chip: "bg-chart-3/15 text-chart-3", wash: "from-chart-3/10", ink: "var(--color-chart-3)", dot: "bg-chart-3" },
  coral: { chip: "bg-chart-2/15 text-chart-2", wash: "from-chart-2/10", ink: "var(--color-chart-2)", dot: "bg-chart-2" },
};

export type MetricTrend =
  /** Values over time, oldest first; drawn as a line in the card's accent. */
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
  /** The accent colour; teal unless set. */
  tone?: MetricTone;
  className?: string;
}

function Sparkline({ points, format = String, ink }: { points: number[]; format?: (value: number) => string; ink: string }) {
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
        stroke={ink}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Dots({ days, dot }: { days: boolean[]; dot: string }) {
  const { t } = useLanguage();
  const count = days.filter(Boolean).length;
  return (
    <div role="img" aria-label={fill(t("blocks.daysOf"), { count, total: days.length })} className="flex h-8 items-center gap-1.5">
      {days.map((on, i) => (
        <span
          key={i}
          className={cn("h-2.5 w-2.5 rounded-full", on ? dot : "border border-muted-foreground")}
        />
      ))}
    </div>
  );
}

export function MetricCard({ icon: Icon, label, value, unit, caption, trend, to, empty, loading = false, tone = "teal", className }: MetricCardProps) {
  const { t } = useLanguage();
  const accent = TONES[tone];
  const hasValue = value !== null && value !== undefined;
  // Numbers get the big size; words ("Steady", "நிலையானது") a smaller one that can wrap.
  const numeric = typeof value === "number" || (typeof value === "string" && /^[\d\s.,/:%-]+$/.test(value));

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-xl border bg-card bg-linear-to-br via-card to-card p-4 text-card-foreground shadow-soft",
        accent.wash,
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", accent.chip)}>
          <Icon className="h-5 w-5" aria-hidden />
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
          {trend?.kind === "sparkline" && <Sparkline points={trend.points} format={trend.format} ink={accent.ink} />}
          {trend?.kind === "dots" && <Dots days={trend.days} dot={accent.dot} />}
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

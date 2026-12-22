// Parts of a whole, compared (#133; dataviz "part-to-whole"): one row per
// part with its name, a bar on a shared baseline and its figure, largest first
// unless the parts have their own order. Replaces the pies, whose close slices
// can't be told apart. One hue; the figure is always printed, so the bar is
// never the only way to read it.
import { cn } from "@/lib/utils";

export interface RankedItem {
  name: string;
  value: number;
}

interface RankedBarsProps {
  items: RankedItem[];
  /** How a figure is printed; plain numbers otherwise. */
  format?: (value: number) => string;
  /** Keep the given order (age bands, levels) instead of sorting largest first. */
  ordered?: boolean;
  /** Shown when there's nothing to compare. */
  emptyText?: string;
  /** Show each part's share of the total after its figure. */
  shares?: boolean;
  className?: string;
}

export function RankedBars({ items, format = (v) => v.toLocaleString(), ordered = false, emptyText = "Nothing yet.", shares = false, className }: RankedBarsProps) {
  const rows = ordered ? items : [...items].sort((a, b) => b.value - a.value);
  const max = Math.max(0, ...rows.map((r) => r.value));
  const total = rows.reduce((sum, r) => sum + r.value, 0);

  if (rows.length === 0 || max === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{emptyText}</p>;
  }

  return (
    <ul className={cn("space-y-3", className)}>
      {rows.map((row) => (
        <li key={row.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(6rem,11rem)_minmax(0,1fr)_auto]">
          <span className="min-w-0 truncate text-sm" title={row.name}>
            {row.name}
          </span>
          <span className="order-last col-span-2 h-2 overflow-hidden rounded-full bg-muted sm:order-none sm:col-span-1" aria-hidden>
            <span className="block h-full rounded-full bg-brand" style={{ width: `${(row.value / max) * 100}%` }} />
          </span>
          <span className="text-right text-sm font-medium tabular-nums">
            {format(row.value)}
            {shares && total > 0 && (
              <span className="ml-1.5 font-normal text-muted-foreground">{Math.round((row.value / total) * 100)}%</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

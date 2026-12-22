// Date ranges and per-day (or per-week) series for the Progress page (#128).
// Pure functions, so the charts and the summary agree and tests can pin them.
import { addDays, addWeeks, endOfDay, startOfDay, startOfWeek, subDays } from "date-fns";
import { dayKey } from "@/lib/dates";

export type RangeKey = "7d" | "30d" | "90d" | "12m";
export const RANGE_KEYS: readonly RangeKey[] = ["7d", "30d", "90d", "12m"];

const RANGE_DAYS: Record<RangeKey, number> = { "7d": 7, "30d": 30, "90d": 90, "12m": 365 };

export interface DateRange {
  start: Date;
  end: Date;
  days: number;
  /** Over 90 days a point a day is too dense, so the charts use weeks. */
  weekly: boolean;
}

/** The last N days up to and including today, in local time. */
export function rangeFor(key: RangeKey, now = new Date()): DateRange {
  const days = RANGE_DAYS[key];
  return { start: startOfDay(subDays(now, days - 1)), end: endOfDay(now), days, weekly: days > 90 };
}

export interface Bucket {
  key: string;
  /** The day, or the Monday that starts the week. */
  date: Date;
}

const weekStart = (date: Date) => startOfWeek(date, { weekStartsOn: 1 });

/** Every day (or week) in the range, oldest first, so gaps show as gaps. */
export function bucketsFor(range: DateRange): Bucket[] {
  const out: Bucket[] = [];
  if (range.weekly) {
    for (let d = weekStart(range.start); d <= range.end; d = addWeeks(d, 1)) out.push({ key: dayKey(d), date: d });
  } else {
    for (let d = range.start; d <= range.end; d = addDays(d, 1)) out.push({ key: dayKey(d), date: d });
  }
  return out;
}

export interface Point {
  key: string;
  date: Date;
  /** null where nothing was logged: the chart leaves a gap rather than inventing a value. */
  value: number | null;
}

/** The average of the values logged in each bucket. */
export function averageSeries<T>(
  items: readonly T[],
  range: DateRange,
  dateOf: (item: T) => string | null,
  valueOf: (item: T) => number | null | undefined,
): Point[] {
  const sums = new Map<string, { total: number; count: number }>();
  for (const item of items) {
    const raw = dateOf(item);
    const value = valueOf(item);
    if (!raw || value === null || value === undefined) continue;
    const date = new Date(raw);
    if (date < range.start || date > range.end) continue;
    const key = dayKey(range.weekly ? weekStart(date) : date);
    const sum = sums.get(key) ?? { total: 0, count: 0 };
    sum.total += value;
    sum.count += 1;
    sums.set(key, sum);
  }
  return bucketsFor(range).map(({ key, date }) => {
    const sum = sums.get(key);
    return { key, date, value: sum ? sum.total / sum.count : null };
  });
}

/** The mean of the non-empty values, or null when there are none. */
export function mean(values: readonly (number | null | undefined)[]): number | null {
  const real = values.filter((v): v is number => typeof v === "number");
  return real.length ? real.reduce((a, b) => a + b, 0) / real.length : null;
}

/** True when the ISO time falls inside the range. */
export const inRange = (iso: string, range: DateRange) => {
  const date = new Date(iso);
  return date >= range.start && date <= range.end;
};

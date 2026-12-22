// The admin pages' date range (#133): days back from now, or every row.

/** Days back from now; null is every row. */
export type Range = 7 | 30 | 90 | null;

export const RANGES: { value: Range; label: string; long: string }[] = [
  { value: 7, label: "7 days", long: "the last 7 days" },
  { value: 30, label: "30 days", long: "the last 30 days" },
  { value: 90, label: "90 days", long: "the last 90 days" },
  { value: null, label: "All time", long: "all time" },
];

/** "the last 30 days", for headings such as "Calls over the last 30 days". */
export const rangeText = (range: Range) => RANGES.find((r) => r.value === range)?.long ?? "all time";

/** The cut-off date for filtering rows in the browser; null keeps every row. */
export const rangeStart = (range: Range, now = new Date()) =>
  range === null ? null : new Date(now.getTime() - range * 24 * 60 * 60 * 1000);

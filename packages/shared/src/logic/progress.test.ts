import { describe, expect, it } from "vitest";
import { averageSeries, bucketsFor, mean, rangeFor } from "./progress";

const now = new Date(2026, 11, 22, 15, 0); // 22 Dec 2026, local time

describe("progress ranges", () => {
  it("covers the last N days including today", () => {
    const r = rangeFor("7d", now);
    expect(r.start).toEqual(new Date(2026, 11, 16));
    expect(r.end.getDate()).toBe(22);
    expect(r.weekly).toBe(false);
    expect(bucketsFor(r).map((b) => b.key)).toEqual([
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
      "2026-12-21",
      "2026-12-22",
    ]);
  });

  it("groups 12 months into Monday weeks", () => {
    const buckets = bucketsFor(rangeFor("12m", now));
    expect(buckets.every((b) => b.date.getDay() === 1)).toBe(true);
    expect(buckets.length).toBeGreaterThanOrEqual(52);
    expect(buckets.at(-1)?.key).toBe("2026-12-21");
  });
});

describe("averageSeries", () => {
  const range = rangeFor("7d", now);
  const at = (d: number, h = 9) => new Date(2026, 11, d, h).toISOString();

  it("averages each day and leaves empty days as gaps", () => {
    const items = [
      { t: at(20), v: 2 },
      { t: at(20, 20), v: 4 },
      { t: at(22), v: 5 },
      { t: at(10), v: 1 }, // before the range
      { t: at(21), v: null },
    ];
    const series = averageSeries(items, range, (i) => i.t, (i) => i.v);
    expect(series.map((p) => p.value)).toEqual([null, null, null, null, 3, null, 5]);
  });

  it("mean ignores gaps", () => {
    expect(mean([null, 2, 4, undefined])).toBe(3);
    expect(mean([null])).toBeNull();
  });
});

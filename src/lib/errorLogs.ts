// The error log page's helpers (#133): severity from the message, and the
// figures and charts for the errors under the filters.
import type { Range } from "@/lib/adminRange";

export interface AdminErrorLog {
  id: string;
  function_name: string;
  error_message: string;
  model_used: string | null;
  response_time_ms: number | null;
  created_at: string;
}

export type Severity = "critical" | "error" | "warning";

/** Worked out from the message, as the logs have no level of their own. */
export function getSeverity(message: string | null): Severity {
  const lower = (message ?? "").toLowerCase();
  if (lower.includes("critical") || lower.includes("fatal") || lower.includes("crash")) return "critical";
  if (lower.includes("warning") || lower.includes("deprecat")) return "warning";
  return "error";
}

const DAY = 24 * 60 * 60 * 1000;

/** The figures and charts for the errors under the filters. */
export function summarise(logs: AdminErrorLog[], range: Range, now = new Date()) {
  const lastDay = logs.filter((l) => now.getTime() - new Date(l.created_at).getTime() < DAY).length;
  const critical = logs.filter((l) => getSeverity(l.error_message) === "critical").length;

  const days = range ?? 90;
  const counts = new Map<string, number>();
  for (const l of logs) {
    const key = new Date(l.created_at).toDateString();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const perDay = Array.from({ length: days }, (_, i) => {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - (days - 1 - i));
    return {
      label: day.toLocaleDateString(undefined, { day: "numeric", month: "short" }),
      errors: counts.get(day.toDateString()) ?? 0,
    };
  });

  const tally = (key: (l: AdminErrorLog) => string | null) => {
    const map = new Map<string, number>();
    for (const l of logs) {
      const k = key(l);
      if (k) map.set(k, (map.get(k) ?? 0) + 1);
    }
    return [...map].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  };
  const byFeature = tally((l) => l.function_name || "unknown");
  // The first few words of the message, so "Timeout after 12000 ms" and "Timeout after 9000 ms" group.
  const messages = tally((l) => (l.error_message ? l.error_message.split(/[\s:]+/).slice(0, 3).join(" ").slice(0, 40) : null)).slice(0, 7);

  return { lastDay, critical, perDay, byFeature, messages };
}

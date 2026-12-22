import { describe, expect, it } from "vitest";
import { getSeverity, summarise, type AdminErrorLog } from "./errorLogs";

const now = new Date("2026-12-22T12:00:00");
const log = (id: string, hoursAgo: number, message: string, feature = "chat-with-ai"): AdminErrorLog => ({
  id,
  function_name: feature,
  error_message: message,
  model_used: null,
  response_time_ms: null,
  created_at: new Date(now.getTime() - hoursAgo * 3600_000).toISOString(),
});

describe("getSeverity", () => {
  it("reads the level from the message", () => {
    expect(getSeverity("Fatal: worker crashed")).toBe("critical");
    expect(getSeverity("Deprecated parameter")).toBe("warning");
    expect(getSeverity("Timeout after 12000 ms")).toBe("error");
    expect(getSeverity(null)).toBe("error");
  });
});

describe("summarise", () => {
  const logs = [
    log("a", 1, "Timeout after 12000 ms"),
    log("b", 5, "Timeout after 9000 ms"),
    log("c", 30, "Fatal: worker crashed", "transcribe-audio"),
    log("d", 24 * 6, "Rate limit reached", "transcribe-audio"),
  ];

  it("counts the last day and the critical errors", () => {
    const s = summarise(logs, 7, now);
    expect(s.lastDay).toBe(2);
    expect(s.critical).toBe(1);
  });

  it("has one bar per day of the range, today last", () => {
    const s = summarise(logs, 7, now);
    expect(s.perDay).toHaveLength(7);
    expect(s.perDay.at(-1)?.errors).toBe(2);
    expect(s.perDay.reduce((sum, d) => sum + d.errors, 0)).toBe(4);
    expect(summarise(logs, null, now).perDay).toHaveLength(90);
  });

  it("groups by feature and by the start of the message, most first", () => {
    const s = summarise(logs, 7, now);
    expect(s.byFeature).toEqual([
      { name: "chat-with-ai", value: 2 },
      { name: "transcribe-audio", value: 2 },
    ]);
    expect(s.messages[0]).toEqual({ name: "Timeout after 12000", value: 1 });
    expect(s.messages).toHaveLength(4);
  });
});

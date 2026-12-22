import { describe, expect, it } from "vitest";
import { relativeTime } from "./relativeTime";

const now = new Date("2026-12-22T12:00:00Z");

describe("relativeTime", () => {
  it("rounds to the largest whole unit", () => {
    expect(relativeTime("2026-12-22T11:55:00Z", "en-GB", now)).toBe("5 minutes ago");
    expect(relativeTime("2026-12-22T09:00:00Z", "en-GB", now)).toBe("3 hours ago");
    expect(relativeTime("2026-12-21T12:00:00Z", "en-GB", now)).toBe("yesterday");
    expect(relativeTime("2026-12-08T12:00:00Z", "en-GB", now)).toBe("2 weeks ago");
  });

  it("says now under a minute", () => {
    expect(relativeTime("2026-12-22T11:59:40Z", "en-GB", now)).toBe("now");
  });

  it("uses the member's language", () => {
    expect(relativeTime("2026-12-22T09:00:00Z", "ms-MY", now)).toBe("3 jam lalu");
  });
});

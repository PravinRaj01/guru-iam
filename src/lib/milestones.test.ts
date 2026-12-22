import { describe, expect, it } from "vitest";
import { isMilestone, nextMilestone } from "./milestones";

describe("milestones", () => {
  it("finds the next milestone and the one before it", () => {
    expect(nextMilestone(0)).toMatchObject({ days: 1, from: 0 });
    expect(nextMilestone(7)).toMatchObject({ days: 30, from: 7 });
    expect(nextMilestone(200)).toMatchObject({ days: 365, from: 180 });
    expect(nextMilestone(365)).toBeNull();
  });

  it("knows a milestone day", () => {
    expect(isMilestone(30)).toBe(true);
    expect(isMilestone(31)).toBe(false);
  });
});

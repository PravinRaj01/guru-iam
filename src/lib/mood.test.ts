import { describe, expect, it } from "vitest";
import { MOODS, moodFor, moodScore } from "./mood";

describe("moodScore", () => {
  it("scores the check-in moods from 5 to 1, ignoring case and spaces", () => {
    expect(moodScore("Great")).toBe(5);
    expect(moodScore(" good ")).toBe(4);
    expect(moodScore("OKAY")).toBe(3);
    expect(moodScore("Struggling")).toBe(2);
    expect(moodScore("Difficult")).toBe(1);
  });

  it("treats the older names as the lowest mood", () => {
    expect(moodScore("bad")).toBe(1);
    expect(moodScore("crisis")).toBe(1);
  });

  it("returns null for anything else, so a chart leaves a gap", () => {
    expect(moodScore("ecstatic")).toBeNull();
    expect(moodScore("")).toBeNull();
    expect(moodScore(null)).toBeNull();
    expect(moodScore(undefined)).toBeNull();
  });
});

describe("moodFor", () => {
  it("lists the five moods best first, one colour token each", () => {
    expect(MOODS.map((m) => m.score)).toEqual([5, 4, 3, 2, 1]);
    expect(new Set(MOODS.map((m) => m.dotClass)).size).toBe(5);
  });

  it("finds a mood the way moodScore scores it", () => {
    expect(moodFor("struggling")?.value).toBe("Struggling");
    expect(moodFor("crisis")?.value).toBe("Difficult");
    expect(moodFor("ecstatic")).toBeUndefined();
    expect(moodFor(null)).toBeUndefined();
  });
});

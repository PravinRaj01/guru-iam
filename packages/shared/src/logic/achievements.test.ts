import { describe, expect, it } from "vitest";

import { levelForXp, levelProgress, xpForLevel } from "./achievements";

describe("levels", () => {
  it("needs 200 XP for level 2 and 300 more for level 3", () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(200);
    expect(xpForLevel(3)).toBe(500);
  });

  it("reads the level from the XP", () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(199)).toBe(1);
    expect(levelForXp(200)).toBe(2);
    expect(levelForXp(499)).toBe(2);
    expect(levelForXp(500)).toBe(3);
  });

  it("says how far into the level the XP is", () => {
    expect(levelProgress(250, 2)).toEqual({ into: 50, step: 300, toNext: 250 });
  });
});

import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUNDS, backgroundSrc } from "./backgrounds";

describe("backgroundSrc", () => {
  it("returns a built-in background's path", () => {
    expect(backgroundSrc("/backgrounds/mist.svg")).toBe("/backgrounds/mist.svg");
  });

  it.each([null, undefined, "", "https://example.com/x.png", "/backgrounds/../x.svg"])(
    "ignores %s",
    (value) => {
      expect(backgroundSrc(value)).toBeNull();
    },
  );

  it("has a file in public/ for every background", () => {
    for (const { src } of BACKGROUNDS) {
      expect(existsSync(join(process.cwd(), "public", src))).toBe(true);
    }
  });
});

// tokens.ts is generated from the web's src/index.css (MOBILE_PLAN.md §9). This
// fails when someone changes one without the other: change index.css, then run
// `bun run tokens` in packages/shared.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hslToHex, renderTokens } from "../../scripts/tokens";
import { colors, radius, type } from "./tokens";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8").replace(/\r\n/g, "\n");

describe("design tokens", () => {
  it("match src/index.css", () => {
    expect(read("packages/shared/src/theme/tokens.ts")).toBe(renderTokens(read("src/index.css")));
  });

  it("convert HSL to hex", () => {
    expect(hslToHex([0, 0, 100])).toBe("#ffffff");
    expect(hslToHex([0, 0, 0])).toBe("#000000");
    expect(hslToHex([180, 70, 28])).toBe("#157979");
  });

  it("carry both modes, the radius and the type scale", () => {
    expect(Object.keys(colors.dark)).toEqual(Object.keys(colors.light));
    expect(colors.light.background).toMatch(/^#[0-9a-f]{6}$/);
    expect(radius.lg).toBe(12);
    expect(type.body).toEqual({ fontSize: 15, lineHeight: 22 });
  });
});

// Computes the WCAG contrast of every text and surface pair in src/index.css, in
// both modes, so a token change that makes text hard to read fails here (#123).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "src/index.css"), "utf8");

/** The `--name: H S% L%` tokens declared in one selector's block. */
function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`${selector} not found in index.css`);
  const block = css.slice(start, css.indexOf("\n  }", start));
  const found: Record<string, string> = {};
  for (const [, name, value] of block.matchAll(/--([\w-]+):\s*(\d+(?:\.\d+)?\s+\d+(?:\.\d+)?%\s+\d+(?:\.\d+)?%);/g)) {
    found[name] = value;
  }
  return found;
}

function luminance(hsl: string): number {
  const [h, s, l] = hsl.split(/\s+/).map(parseFloat);
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4);
}

const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const TEXT = 4.5;
const GRAPHIC = 3; // icons, focus rings, large numbers

// [foreground token, background token, minimum]
const PAIRS: [string, string, number][] = [
  ["foreground", "background", TEXT],
  ["card-foreground", "card", TEXT],
  ["card-foreground", "card-raised", TEXT],
  ["popover-foreground", "popover", TEXT],
  ["muted-foreground", "background", TEXT],
  ["muted-foreground", "card", TEXT],
  ["muted-foreground", "card-raised", TEXT],
  ["muted-foreground", "muted", TEXT],
  ["muted-foreground", "popover", TEXT],
  ["primary-foreground", "primary", TEXT],
  ["primary", "background", TEXT], // links
  ["primary", "card", TEXT],
  ["secondary-foreground", "secondary", TEXT],
  ["accent-foreground", "accent", TEXT],
  ["success-foreground", "success", TEXT],
  ["success", "card", TEXT],
  ["warning-foreground", "warning", TEXT],
  ["warning-strong", "card", TEXT],
  ["warning-strong", "background", TEXT],
  ["destructive-foreground", "destructive", TEXT],
  ["destructive", "card", TEXT],
  ["band-foreground", "band", TEXT],
  ["band-muted-foreground", "band", TEXT],
  ["brand", "background", GRAPHIC],
  ["brand", "card", GRAPHIC],
  ["brand", "muted", GRAPHIC],
  ["ring", "background", GRAPHIC],
  ["ring", "card", GRAPHIC],
];

describe.each([
  ["light", ":root"],
  ["dark", ".dark"],
])("%s mode tokens", (_mode, selector) => {
  const t = tokens(selector);

  it.each(PAIRS)("%s on %s reaches %s:1", (fg, bg, min) => {
    expect(t[fg], `--${fg}`).toBeDefined();
    expect(t[bg], `--${bg}`).toBeDefined();
    expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(min);
  });

  // Moods also carry an emoji and a label; their light step still clears the
  // card (the dataviz validator's 2:1 floor for an ordinal ramp's light end).
  it.each(["great", "good", "okay", "struggling", "difficult"])("mood %s stands out on a card", (mood) => {
    expect(contrast(t[`mood-${mood}`], t.card)).toBeGreaterThanOrEqual(2);
  });
});

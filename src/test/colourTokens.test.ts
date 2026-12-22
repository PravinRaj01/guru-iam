// Colours come from the theme tokens in src/index.css (brand, status, mood,
// chart), so they follow light and dark mode. This fails on a new hard-coded
// Tailwind palette class (`text-green-600`, `bg-amber-500/20`) or a quoted hex
// colour in the source (#132).
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");

const PALETTE =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const UTILITY =
  "text|bg|border(?:-[trblxy])?|ring|ring-offset|from|via|to|fill|stroke|shadow|outline|divide|accent|caret|decoration|placeholder";
// `text-red-500`, `hover:bg-amber-500/20`, `from-green-500`, `text-white`, `border-white/20`.
const PALETTE_CLASS = new RegExp(`(?<![\\w-])(?:${UTILITY})-(?:(?:${PALETTE})-\\d{2,3}|white|black)(?:/\\d+)?(?![\\w-])`, "g");
const HEX = /["'`]#[0-9a-fA-F]{3,8}["'`]/g;

// The only exceptions, each with its reason.
const ALLOWED: { file: string; match: RegExp; why: string }[] = [
  // A dimming scrim behind dialogs is black in both themes on purpose.
  ...["alert-dialog", "dialog", "drawer", "sheet"].map((name) => ({
    file: `components/ui/${name}.tsx`,
    match: /^bg-black\/\d+$/,
    why: "modal scrim",
  })),
  // Attribute selectors that target Recharts' own default strokes, not colours we set.
  { file: "components/ui/chart.tsx", match: /^['"]#(?:ccc|fff)['"]$/, why: "Recharts selector" },
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function findings(): string[] {
  const found: string[] = [];
  for (const path of sourceFiles(SRC)) {
    const file = relative(SRC, path).split("\\").join("/");
    const lines = readFileSync(path, "utf8").split(/\r?\n/);
    lines.forEach((line, i) => {
      for (const [hit] of [...line.matchAll(PALETTE_CLASS), ...line.matchAll(HEX)]) {
        if (ALLOWED.some((a) => a.file === file && a.match.test(hit))) continue;
        found.push(`${file}:${i + 1} ${hit}`);
      }
    });
  }
  return found;
}

describe("colour tokens", () => {
  it("uses theme tokens instead of hard-coded palette classes or hex colours", () => {
    expect(findings()).toEqual([]);
  });

  it("would catch the usual hard-coded forms", () => {
    const sample = 'className="text-green-600 hover:bg-amber-500/20 from-red-500 border-white/20 text-success" fill="#10b981"';
    expect([...sample.matchAll(PALETTE_CLASS)].map(([m]) => m)).toEqual([
      "text-green-600",
      "bg-amber-500/20",
      "from-red-500",
      "border-white/20",
    ]);
    expect([...sample.matchAll(HEX)]).toHaveLength(1);
  });
});

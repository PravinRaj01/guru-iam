/**
 * The built-in backgrounds in public/backgrounds/ (#120). The profile stores the
 * path; the backend refuses anything outside /backgrounds/, and the page only
 * draws a path from this list, so an old upload address is ignored.
 */
export const BACKGROUNDS = [
  { id: "mist", src: "/backgrounds/mist.svg", labelKey: "settings.background.mist" },
  { id: "dawn", src: "/backgrounds/dawn.svg", labelKey: "settings.background.dawn" },
  { id: "forest", src: "/backgrounds/forest.svg", labelKey: "settings.background.forest" },
  { id: "dusk", src: "/backgrounds/dusk.svg", labelKey: "settings.background.dusk" },
] as const;

export type Background = (typeof BACKGROUNDS)[number];

/** The src to draw for a stored profile value, or null when it isn't a built-in one. */
export function backgroundSrc(value: string | null | undefined): string | null {
  return BACKGROUNDS.find((b) => b.src === value)?.src ?? null;
}

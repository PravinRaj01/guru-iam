import { useEffect, useState } from "react";

/**
 * Resolves a colour token such as `--primary` (stored as "H S% L%") into a
 * colour string a canvas understands. Canvas APIs (Chart.js) can't resolve
 * `hsl(var(--primary))` the way CSS can, so they read the value at draw time.
 */
export function cssColor(token: string, alpha?: number): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  if (!value) return alpha === undefined ? "gray" : `rgba(128, 128, 128, ${alpha})`;
  return alpha === undefined ? `hsl(${value})` : `hsl(${value} / ${alpha})`;
}

/**
 * Changes whenever the `class` on <html> changes (light/dark), so a canvas
 * chart can list it as an effect dependency and redraw with the new colours.
 */
export function useThemeVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const observer = new MutationObserver(() => setVersion((v) => v + 1));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return version;
}

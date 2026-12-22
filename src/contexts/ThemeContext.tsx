import { useEffect, type ReactNode } from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";

/** Light, dark or the device's own setting (#119). Kept in localStorage, per device. */
export const THEME_STORAGE_KEY = "guru-theme";

/**
 * Keeps the PWA's `theme-color` (the phone's status bar) on the page colour, so
 * the bar turns dark with the page instead of staying a bright strip.
 */
function ThemeColorSync() {
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => {
      const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      const background = getComputedStyle(root).getPropertyValue("--background").trim();
      if (meta && background) meta.content = `hsl(${background})`;
    };
    sync();
    // next-themes sets the class in its own effect, which runs after this
    // child's, so follow the class itself rather than the theme value.
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  return null;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      storageKey={THEME_STORAGE_KEY}
      disableTransitionOnChange
    >
      <ThemeColorSync />
      {children}
    </NextThemesProvider>
  );
}

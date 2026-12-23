// Light, dark or system, saved on the phone like the web's choice (MOBILE_PLAN.md
// §9). The choice is applied with Appearance.setColorScheme, so native views
// (pickers, the keyboard, system dialogs) follow it too, and useColorScheme
// reports the result.
import { DarkTheme, DefaultTheme, ThemeProvider as NavigationThemeProvider } from "expo-router/react-navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Appearance, useColorScheme } from "react-native";

import { deviceStorage } from "@/lib/storage";
import { colors, type Palette, type Scheme } from "@/theme";

export type ThemeMode = "system" | "light" | "dark";

/** The same key as the web's next-themes storage, for one name everywhere. */
export const THEME_KEY = "guru-theme";

const readMode = (): ThemeMode => {
  const stored = deviceStorage.getItem(THEME_KEY);
  return stored === "light" || stored === "dark" ? stored : "system";
};

interface ThemeValue {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  scheme: Scheme;
  colors: Palette;
}

const ThemeContext = createContext<ThemeValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readMode);
  const scheme: Scheme = useColorScheme() === "dark" ? "dark" : "light";

  useEffect(() => {
    Appearance.setColorScheme(mode === "system" ? "auto" : mode);
  }, [mode]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    deviceStorage.setItem(THEME_KEY, next);
  }, []);

  const value = useMemo(() => ({ mode, setMode, scheme, colors: colors[scheme] }), [mode, setMode, scheme]);

  // Navigation surfaces (stack backgrounds, headers) use the same tokens.
  const navigationTheme = useMemo(() => {
    const base = scheme === "dark" ? DarkTheme : DefaultTheme;
    const palette = colors[scheme];
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: palette.primary,
        background: palette.background,
        card: palette.card,
        text: palette.foreground,
        border: palette.border,
        notification: palette.destructive,
      },
    };
  }, [scheme]);

  return (
    <ThemeContext.Provider value={value}>
      <NavigationThemeProvider value={navigationTheme}>{children}</NavigationThemeProvider>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside <ThemeProvider>");
  return value;
}

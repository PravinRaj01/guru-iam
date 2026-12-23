// The app's root: the API client set up first, then fonts, then the providers
// and a stack holding the tabs and the screens opened from them.
import "@/lib/api";

import { AlfaSlabOne_400Regular, useFonts } from "@expo-google-fonts/alfa-slab-one";
import * as SplashScreen from "expo-splash-screen";
import { Stack } from "expo-router/stack";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";

import { LanguageProvider, useLanguage } from "@/providers/language-provider";
import { QueryProvider } from "@/providers/query-provider";
import { ThemeProvider, useTheme } from "@/providers/theme-provider";

SplashScreen.preventAutoHideAsync();

function RootStack() {
  const { t } = useLanguage();
  const { scheme, colors } = useTheme();
  return (
    <>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Stack screenOptions={{ contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="settings"
          options={{
            title: t("settings.title"),
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.foreground,
            headerShadowVisible: false,
          }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ AlfaSlabOne_400Regular });
  const ready = fontsLoaded || fontError !== null;

  useEffect(() => {
    // A font that fails to load falls back to the system font; don't hold the splash.
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;
  return (
    <QueryProvider>
      <LanguageProvider>
        <ThemeProvider>
          <RootStack />
        </ThemeProvider>
      </LanguageProvider>
    </QueryProvider>
  );
}

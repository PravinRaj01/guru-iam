// The app's root: the API client set up first, then fonts, then the providers
// and a stack whose screens depend on who is signed in (MOBILE_PLAN.md §7):
// the welcome screens when signed out, onboarding for a new account, and the
// tabs for everyone else. Push (reminders on this phone) and the app lock sit
// inside auth. The splash stays up until fonts are loaded and a saved session
// has been checked.
import "@/lib/intl-polyfills";
import "@/lib/api";

import { AlfaSlabOne_400Regular, useFonts } from "@expo-google-fonts/alfa-slab-one";
import * as SplashScreen from "expo-splash-screen";
import { Stack } from "expo-router/stack";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";

import { DialogHost } from "@/components/dialog";
import { AuthProvider, useAuth } from "@/providers/auth-provider";
import { LanguageProvider, useLanguage } from "@/providers/language-provider";
import { LockProvider } from "@/providers/lock-provider";
import { PushProvider } from "@/providers/push-provider";
import { QueryProvider } from "@/providers/query-provider";
import { ThemeProvider, useTheme } from "@/providers/theme-provider";
import { SETTINGS_SECTIONS } from "@/screens/settings/sections";

SplashScreen.preventAutoHideAsync();

function RootStack() {
  const { t } = useLanguage();
  const { scheme, colors } = useTheme();
  const { status } = useAuth();

  useEffect(() => {
    if (status !== "loading") SplashScreen.hideAsync();
  }, [status]);

  if (status === "loading") return null;
  // A screen opened over the tabs: a plain header with the back button.
  const pageHeader = {
    headerShown: true,
    headerStyle: { backgroundColor: colors.background },
    headerTintColor: colors.foreground,
    headerShadowVisible: false,
  };
  // A native bottom sheet over the current screen (the coach's chats and help),
  // with rounded top corners like the app's action sheets (#266).
  const sheet = (detents: number[]) => ({
    presentation: "formSheet" as const,
    sheetAllowedDetents: detents,
    sheetGrabberVisible: true,
    sheetCornerRadius: 28,
    contentStyle: { backgroundColor: colors.background },
  });
  return (
    <>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Protected guard={status === "signedOut"}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={status === "onboarding"}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
        <Stack.Protected guard={status === "signedIn"}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="settings/index" options={{ ...pageHeader, title: t("settings.title") }} />
          <Stack.Screen
            name="settings/[section]"
            options={({ route }) => {
              const id = (route.params as { section?: string } | undefined)?.section;
              const section = SETTINGS_SECTIONS.find((s) => s.id === id);
              return { ...pageHeader, title: t(section ? section.label : "settings.title") };
            }}
          />
          {/* Outside the tabs, so Today, Recovery and a reminder can all open it, and Back returns there. */}
          <Stack.Screen name="check-in" options={{ ...pageHeader, title: t("checkIn.title") }} />
          <Stack.Screen name="notifications" options={{ ...pageHeader, title: t("notifications.title") }} />
          <Stack.Screen name="chats" options={sheet([0.6, 1])} />
          <Stack.Screen name="crisis-help" options={sheet([0.7, 1])} />
          <Stack.Screen name="post/[id]" options={sheet([0.75, 1])} />
          <Stack.Screen name="share-milestone" options={sheet([1])} />
          <Stack.Screen name="edit-post" options={sheet([0.6, 1])} />
          <Stack.Screen
            name="level-up"
            options={{
              presentation: "fullScreenModal",
              animation: "fade",
              contentStyle: { backgroundColor: colors.background },
            }}
          />
        </Stack.Protected>
        {/* The emailed links (App Links, #252): open whatever the status. */}
        <Stack.Screen name="confirm-email" />
        <Stack.Screen name="reset-password" />
      </Stack>
      <DialogHost />
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ AlfaSlabOne_400Regular });
  // A font that fails to load falls back to the system font; don't wait for it.
  if (!fontsLoaded && fontError === null) return null;
  return (
    <QueryProvider>
      <LanguageProvider>
        <ThemeProvider>
          <AuthProvider>
            <PushProvider>
              <LockProvider>
                <RootStack />
              </LockProvider>
            </PushProvider>
          </AuthProvider>
        </ThemeProvider>
      </LanguageProvider>
    </QueryProvider>
  );
}

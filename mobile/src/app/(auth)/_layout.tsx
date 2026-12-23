// The signed-out screens: the welcome screen first, then sign in, sign up and
// forgot password with a back button and no title (each screen's card has one).
import { Stack } from "expo-router/stack";

import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";

export const unstable_settings = { anchor: "welcome" };

export default function AuthLayout() {
  const { colors } = useTheme();
  const { t } = useLanguage();
  return (
    <Stack
      screenOptions={{
        title: "",
        headerBackTitle: t("common.back"),
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="welcome" options={{ headerShown: false }} />
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="sign-up" />
      <Stack.Screen name="forgot-password" />
    </Stack>
  );
}

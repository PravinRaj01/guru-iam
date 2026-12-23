// The top of every tab: the Guru wordmark and a settings button, like the
// web's top bar. It sits below the status bar.
import { Image } from "expo-image";
import { Link } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/components/app-text";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, spacing } from "@/theme";

export function AppHeader() {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingTop: top + spacing.sm }]}>
      <View style={styles.brand} accessible accessibilityRole="header" accessibilityLabel="Guru">
        <Image source={require("@/assets/images/logo.webp")} style={styles.logo} contentFit="contain" />
        <AppText variant="title" display tone="primary">
          guru.
        </AppText>
      </View>
      <Link href="/settings" asChild>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("nav.settings")}
          hitSlop={spacing.sm}
          style={({ pressed }) => [styles.button, { backgroundColor: pressed ? colors.accent : "transparent" }]}
        >
          <SymbolView
            name={{ ios: "gearshape", android: "settings", web: "settings" }}
            size={24}
            tintColor={colors.foreground}
          />
        </Pressable>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  brand: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  logo: { width: 32, height: 32 },
  button: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});

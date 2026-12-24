// The top of every tab: the Guru wordmark, the notifications bell with its
// unread count, and a settings button, like the web's top bar. It sits below
// the status bar.
import { Image } from "expo-image";
import { Link } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { useNotifications } from "@/lib/use-notifications";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, spacing } from "@/theme";

export function AppHeader() {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { top } = useSafeAreaInsets();
  const { unread } = useNotifications();
  const bellLabel = unread > 0 ? fill(t("notifications.openUnread"), { count: unread }) : t("notifications.open");
  return (
    <View style={[styles.bar, { paddingTop: top + spacing.sm }]}>
      <View style={styles.brand} accessible accessibilityRole="header" accessibilityLabel="Guru">
        <Image source={require("@/assets/images/logo.webp")} style={styles.logo} contentFit="contain" />
        <AppText variant="title" display tone="primary">
          guru.
        </AppText>
      </View>
      <View style={styles.actions}>
        <Link href="/notifications" asChild>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={bellLabel}
            hitSlop={spacing.xs}
            style={({ pressed }) => [styles.button, { backgroundColor: pressed ? colors.accent : "transparent" }]}
          >
            <SymbolView
              name={{
                ios: "bell",
                android: "notifications",
                web: "notifications",
              }}
              size={24}
              tintColor={colors.foreground}
            />
            {unread > 0 ? (
              <View
                style={[
                  styles.badge,
                  {
                    backgroundColor: colors.destructive,
                    borderColor: colors.background,
                  },
                ]}
              >
                <AppText variant="caption" weight="700" style={{ color: colors["destructive-foreground"] }}>
                  {unread > 9 ? "9+" : unread}
                </AppText>
              </View>
            ) : null}
          </Pressable>
        </Link>
        <Link href="/settings" asChild>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("nav.settings")}
            hitSlop={spacing.xs}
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
  // Far enough apart to read as two buttons; the hit slops (xs each) don't meet.
  actions: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  badge: {
    position: "absolute",
    top: 4,
    right: 2,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  button: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});

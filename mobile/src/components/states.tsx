// The loading, error and offline states every data screen shares, in the
// web's words (blocks.*), so a screen never just stays blank.
import { SymbolView } from "expo-symbols";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing } from "@/theme";

/** A spinner with "Loading…" read out. */
export function LoadingState({ compact = false }: { compact?: boolean }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t("common.loading")}
      style={[styles.center, compact ? styles.compact : styles.full]}
    >
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

/** Couldn't load: what to check, and a button to try again. */
export function ErrorState({ onRetry, retrying = false }: { onRetry: () => void; retrying?: boolean }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  return (
    <View style={[styles.error, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <SymbolView
        name={{ ios: "wifi.exclamationmark", android: "cloud_off", web: "cloud_off" }}
        size={28}
        tintColor={colors["muted-foreground"]}
      />
      <AppText weight="600" accessibilityRole="alert">
        {t("blocks.errorTitle")}
      </AppText>
      <AppText tone="muted" style={styles.hint}>
        {t("blocks.errorHint")}
      </AppText>
      <Button variant="outline" label={t("blocks.retry")} loading={retrying} onPress={onRetry} />
    </View>
  );
}

/** Shown above data that came from the phone because the server couldn't be reached. */
export function OfflineNote() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  return (
    <View style={[styles.offline, { backgroundColor: colors.muted }]}>
      <SymbolView
        name={{ ios: "wifi.slash", android: "cloud_off", web: "cloud_off" }}
        size={18}
        tintColor={colors["muted-foreground"]}
      />
      <AppText variant="caption" tone="muted" style={styles.offlineText} accessibilityLiveRegion="polite">
        {t("mobile.offlineData")}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  full: { flex: 1, minHeight: 240 },
  compact: { minHeight: 64 },
  error: {
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.xl,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
  },
  hint: { textAlign: "center", marginBottom: spacing.xs },
  offline: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  offlineText: { flex: 1 },
});

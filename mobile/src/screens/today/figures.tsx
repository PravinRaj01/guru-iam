// The check-in streak and the last mood, side by side, from the web's metric
// cards. Each says what to do when there's nothing to show yet; the check-in
// itself is one tap away in today's plan above, so the cards don't repeat it.
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { fill } from "@guru/shared/i18n";
import { moodFor } from "@guru/shared/logic/mood";

import { AppText } from "@/components/app-text";
import { LoadingState } from "@/components/states";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing, type Palette } from "@/theme";

function Figure({
  icon,
  tone,
  label,
  loading,
  children,
}: {
  icon: SymbolViewProps["name"];
  tone: keyof Palette;
  label: string;
  loading: boolean;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.figure, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.labelRow}>
        <View style={[styles.icon, { backgroundColor: `${colors[tone]}26` }]}>
          <SymbolView name={icon} size={18} tintColor={colors[tone]} />
        </View>
        <AppText variant="caption" tone="muted" weight="600" style={styles.flex} numberOfLines={2}>
          {label}
        </AppText>
      </View>
      {loading ? <LoadingState compact /> : children}
    </View>
  );
}

export function Figures({
  loading,
  streak,
  best,
  last7,
  mood,
}: {
  loading: boolean;
  /** The current streak, or null when there's none running. */
  streak: number | null;
  best: number;
  last7: boolean[];
  mood: string | null;
}) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const lastMood = moodFor(mood);

  return (
    <View style={styles.row}>
      <Figure icon={{ ios: "flame.fill", android: "local_fire_department", web: "local_fire_department" }} tone="warning-strong" label={t("dashboard.metric.streak")} loading={loading}>
        {streak ? (
          <View style={styles.body}>
            <AppText variant="title" weight="700">
              {streak}{" "}
              <AppText tone="muted">{t(streak === 1 ? "dashboard.unit.day" : "dashboard.unit.days")}</AppText>
            </AppText>
            {best > 0 ? (
              <AppText variant="caption" tone="muted">
                {best === 1 ? t("dashboard.metric.streakBestOne") : fill(t("dashboard.metric.streakBest"), { days: best })}
              </AppText>
            ) : null}
            {/* The last seven days; the count above says the same in words. */}
            <View style={styles.dots} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              {last7.map((on, i) => (
                <View key={i} style={[styles.dot, { backgroundColor: on ? colors["warning-strong"] : colors.muted }]} />
              ))}
            </View>
          </View>
        ) : (
          <View style={styles.body}>
            <AppText tone="muted">{t("dashboard.metric.streakEmpty")}</AppText>
          </View>
        )}
      </Figure>

      <Figure icon={{ ios: "face.smiling", android: "mood", web: "mood" }} tone="mood-great" label={t("dashboard.metric.mood")} loading={loading}>
        {lastMood ? (
          <View style={styles.body}>
            <AppText variant="title" weight="700">
              {`${lastMood.emoji} ${t(lastMood.labelKey)}`}
            </AppText>
            <AppText variant="caption" tone="muted">
              {t("dashboard.metric.moodCaption")}
            </AppText>
          </View>
        ) : (
          <View style={styles.body}>
            <AppText tone="muted">{t("dashboard.metric.moodEmpty")}</AppText>
          </View>
        )}
      </Figure>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: spacing.md },
  figure: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  labelRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  icon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1 },
  body: { gap: spacing.sm },
  dots: { flexDirection: "row", gap: 4, marginTop: spacing.xs },
  dot: { flex: 1, height: 6, borderRadius: 3 },
});

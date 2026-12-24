// The big days-sober counter, as on the web (#151): the count, since when, a
// live clock, the climb to the next milestone, and recording a relapse.
// Share Milestone opens the share sheet (M7).
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { differenceInDays, differenceInSeconds } from "date-fns";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { ApiError } from "@guru/shared/api/client";
import { createRelapse } from "@guru/shared/api/recoveryService";
import { dateLocales, fill } from "@guru/shared/i18n";
import { nextMilestone } from "@guru/shared/logic/milestones";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { ProgressBar } from "@/components/progress-bar";
import { dialog } from "@/components/dialog";
import { PROFILE_KEY } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { fonts, radius, spacing } from "@/theme";

import { TODAY_KEYS } from "./use-today";

/** Days, hours, minutes and seconds since the start, ticking every second. */
function useSoberTime(startDate: string) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const start = new Date(startDate);
  const seconds = Math.max(0, differenceInSeconds(now, start));
  return {
    days: Math.max(0, differenceInDays(now, start)),
    hours: Math.floor(seconds / 3600) % 24,
    minutes: Math.floor(seconds / 60) % 60,
    seconds: seconds % 60,
  };
}

export function Hero({ startDate }: { startDate: string }) {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const { days, hours, minutes, seconds } = useSoberTime(startDate);
  const [recording, setRecording] = useState(false);

  const next = nextMilestone(days);
  const left = next ? next.days - days : 0;
  const toGo = left === 1 ? t("dashboard.hero.toGoOne") : fill(t("dashboard.hero.toGo"), { days: left });
  const since = new Intl.DateTimeFormat(dateLocales[language], {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(startDate));

  const record = async () => {
    setRecording(true);
    try {
      // The server restarts the sober count in the same save (#13).
      await createRelapse();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: PROFILE_KEY }),
        queryClient.invalidateQueries({ queryKey: TODAY_KEYS.checkIns }),
      ]);
      dialog.alert(t("sobriety.recorded"), t("sobriety.recordedDesc"), undefined, { tone: "success" });
    } catch (error) {
      dialog.alert(
        t("common.error"),
        t(error instanceof ApiError ? "auth.somethingWrong" : "mobile.needsConnection"),
        undefined,
        { tone: "error" },
      );
    } finally {
      setRecording(false);
    }
  };

  const confirmRelapse = () =>
    dialog.alert(t("sobriety.recordRelapse"), t("sobriety.relapseDesc"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("sobriety.recordRelapseBtn"), style: "destructive", onPress: () => void record() },
    ]);

  const clock = [
    { value: hours, label: t("sobriety.hours") },
    { value: minutes, label: t("sobriety.minutes") },
    { value: seconds, label: t("sobriety.seconds") },
  ];

  return (
    <View
      style={[
        styles.hero,
        { backgroundColor: colors.card, borderColor: `${colors.warning}55`, shadowColor: colors.foreground },
      ]}
    >
      {/* The warm amber wash of the web's counter. */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: `${colors.warning}14` }]} />
      <AppText variant="heading" weight="600" accessibilityRole="header" style={styles.center}>
        {t("sobriety.title")}
      </AppText>
      <View accessible accessibilityLabel={`${days} ${t(days === 1 ? "dashboard.unit.day" : "dashboard.unit.days")}`}>
        <AppText style={[styles.days, { color: colors["warning-strong"], fontFamily: fonts.display }]}>{days}</AppText>
      </View>
      <View style={styles.caption}>
        <AppText tone="muted" style={styles.center}>
          {t("sobriety.keepGoing")}
        </AppText>
        <AppText variant="caption" tone="muted" style={styles.center}>
          {fill(t("dashboard.hero.since"), { date: since })}
        </AppText>
      </View>

      {/* The clock isn't read out every second: it's decoration around the days. */}
      <View
        style={[styles.clock, { borderColor: colors.border }]}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        {clock.map(({ value, label }) => (
          <View key={label} style={styles.clockCell}>
            <AppText variant="title" weight="700" style={styles.tabular}>
              {value}
            </AppText>
            <AppText variant="caption" tone="muted" numberOfLines={1}>
              {label}
            </AppText>
          </View>
        ))}
      </View>

      {next ? (
        <View style={styles.next}>
          <View style={styles.nextRow}>
            <AppText weight="600" style={styles.flex}>
              {fill(t("dashboard.hero.next"), { label: t(next.labelKey) })}
            </AppText>
            <AppText tone="muted">{toGo}</AppText>
          </View>
          <ProgressBar value={days - next.from} max={next.days - next.from} label={toGo} color={colors.success} />
        </View>
      ) : (
        <AppText weight="600">{t("dashboard.hero.allMilestones")}</AppText>
      )}

      <Button label={t("sobriety.shareMilestone")} onPress={() => router.push("/share-milestone")} />
      <Button
        variant="outline"
        label={t("sobriety.iRelapsed")}
        loading={recording}
        onPress={confirmRelapse}
        style={{ borderColor: `${colors.destructive}80` }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    overflow: "hidden",
    borderWidth: 1,
    borderRadius: radius.lg + 4,
    padding: spacing.xl,
    gap: spacing.lg,
    elevation: 2,
  },
  center: { textAlign: "center" },
  days: { fontSize: 88, lineHeight: 100, textAlign: "center" },
  caption: { gap: spacing.xs, marginTop: -spacing.sm },
  clock: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.lg,
  },
  clockCell: { flex: 1, alignItems: "center", gap: 2 },
  tabular: { fontVariant: ["tabular-nums"] },
  next: { gap: spacing.sm },
  nextRow: { flexDirection: "row", alignItems: "baseline", gap: spacing.md },
  flex: { flex: 1 },
});

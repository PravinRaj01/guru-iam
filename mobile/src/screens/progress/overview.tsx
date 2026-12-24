// The Progress page (the web's Progress, #128): one range filter, then the
// summary, mood and urges, health trends, the month and setbacks. Every chart
// has one series and one axis, and each chart region can switch to a table.
// The numbers come from the same rows and shared maths as the web.
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { listGoalCompletions } from "@guru/shared/api/goalsService";
import { listCheckIns, listRelapses } from "@guru/shared/api/recoveryService";
import { listBiometricLogs, type BiometricLog } from "@guru/shared/api/wearablesService";
import { dateLocales, fill, type TranslationKey } from "@guru/shared/i18n";
import { MOODS, moodScore } from "@guru/shared/logic/mood";
import {
  averageSeries,
  inRange,
  mean,
  RANGE_KEYS,
  rangeFor,
  type Point,
  type RangeKey,
} from "@guru/shared/logic/progress";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { Figure } from "@/components/figure";
import { Segmented } from "@/components/segmented";
import { ErrorState, LoadingState, OfflineNote } from "@/components/states";
import { TrendChart, TrendTable } from "@/components/trend-chart";
import { recoveryTab } from "@/lib/sections";
import { openOnWeb } from "@/lib/web";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing } from "@/theme";

import { MonthCalendar } from "./month-calendar";

const RELAPSES_SHOWN = 3;

/** When a reading was taken: the device time if it has one. */
const logTime = (l: BiometricLog) => l.logged_at ?? l.created_at;

export function Overview() {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const locale = dateLocales[language];
  const [rangeKey, setRangeKey] = useState<RangeKey>("30d");
  const range = useMemo(() => rangeFor(rangeKey), [rangeKey]);
  const since = range.start.toISOString();
  const until = range.end.toISOString();
  const [moodTable, setMoodTable] = useState(false);
  const [healthTable, setHealthTable] = useState(false);
  const [allRelapses, setAllRelapses] = useState(false);

  const checkInsQuery = useQuery({
    queryKey: ["check-ins", "progress", rangeKey],
    queryFn: () => listCheckIns({ since, until, order: "asc" }),
  });
  const healthQuery = useQuery({
    queryKey: ["biometric-logs", "progress", rangeKey],
    queryFn: () => listBiometricLogs({ since, until, order: "asc" }),
  });
  // The same raw list Today and Goals read, so it's fetched once.
  const completionsQuery = useQuery({ queryKey: ["goal-completions"], queryFn: listGoalCompletions });
  const relapsesQuery = useQuery({ queryKey: ["relapses"], queryFn: () => listRelapses() });

  const checkIns = useMemo(() => checkInsQuery.data ?? [], [checkInsQuery.data]);
  const logs = useMemo(() => healthQuery.data ?? [], [healthQuery.data]);
  const relapses = relapsesQuery.data ?? [];

  // Formatting -------------------------------------------------------------
  const dayLabel = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const numberFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const longDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" });
  const axisLabel = (p: Point) => dayLabel.format(p.date);
  const tipLabel = (p: Point) =>
    range.weekly ? fill(t("progress.chart.week"), { date: dayLabel.format(p.date) }) : dayLabel.format(p.date);
  const moodAt = (score: number) => MOODS.find((m) => m.score === Math.min(5, Math.max(1, Math.round(score))));
  const moodName = (score: number) => {
    const mood = moodAt(score);
    return mood ? `${mood.emoji} ${t(mood.labelKey)}` : numberFormat.format(score);
  };
  const urgeText = (v: number) => `${numberFormat.format(v)}/10`;
  const sleepText = (v: number) => `${numberFormat.format(v)} h`;
  const heartText = (v: number) => `${Math.round(v)} bpm`;
  const stepsText = (v: number) => Math.round(v).toLocaleString(locale);

  // Series ------------------------------------------------------------------
  const moodPoints = useMemo(
    () =>
      averageSeries(
        checkIns,
        range,
        (c) => c.created_at,
        (c) => moodScore(c.mood),
      ),
    [checkIns, range],
  );
  const urgePoints = useMemo(
    () =>
      averageSeries(
        checkIns,
        range,
        (c) => c.created_at,
        (c) => c.urge_intensity,
      ),
    [checkIns, range],
  );
  const sleepPoints = useMemo(() => averageSeries(logs, range, logTime, (l) => l.sleep_hours), [logs, range]);
  const heartPoints = useMemo(() => averageSeries(logs, range, logTime, (l) => l.heart_rate), [logs, range]);
  const stepsPoints = useMemo(() => averageSeries(logs, range, logTime, (l) => l.steps), [logs, range]);

  // Summary -----------------------------------------------------------------
  const checkInDays = new Set(checkIns.map((c) => new Date(c.created_at).toDateString())).size;
  const avgMood = mean(checkIns.map((c) => moodScore(c.mood)));
  const urges = checkIns.map((c) => c.urge_intensity);
  const avgUrge = mean(urges);
  const maxUrge = urges.reduce<number | null>((m, u) => (u === null ? m : Math.max(m ?? 0, u)), null);
  const goalDays = (completionsQuery.data ?? []).filter((c) => inRange(`${c.completion_date}T12:00:00`, range)).length;
  const average = (value: number | null, format: (v: number) => string) =>
    value === null ? undefined : fill(t("progress.chart.average"), { value: format(value) });

  const tableRows = (series: Point[][], formats: ((v: number) => string)[]) =>
    series[0]
      .map((p, i) => ({
        key: p.key,
        cells: [tipLabel(p), ...series.map((s, j) => (s[i].value === null ? "–" : formats[j](s[i].value!)))],
        any: series.some((s) => s[i].value !== null),
      }))
      .filter((r) => r.any)
      .reverse();

  const tableToggle = (on: boolean, set: (v: boolean) => void) => (
    <Button
      variant="ghost"
      label={on ? t("progress.showCharts") : t("progress.showTable")}
      onPress={() => set(!on)}
      style={styles.toggle}
    />
  );

  const hasHealth = logs.some((l) => l.sleep_hours !== null || l.heart_rate !== null || l.steps !== null);
  const shownRelapses = allRelapses ? relapses : relapses.slice(0, RELAPSES_SHOWN);
  const offline = (checkInsQuery.isError && !!checkInsQuery.data) || (healthQuery.isError && !!healthQuery.data);

  const figureText = (value: string, caption?: string) => (
    <View style={styles.figureBody}>
      <AppText variant="title" weight="700">
        {value}
      </AppText>
      {caption ? (
        <AppText variant="caption" tone="muted">
          {caption}
        </AppText>
      ) : null}
    </View>
  );
  const figureEmpty = (message: string, action?: { label: string; onPress: () => void }) => (
    <View style={styles.figureBody}>
      <AppText tone="muted">{message}</AppText>
      {action ? <Button variant="outline" label={action.label} onPress={action.onPress} /> : null}
    </View>
  );

  return (
    <View style={styles.page}>
      {/* One filter above everything it changes. */}
      <View style={styles.filter}>
        <AppText variant="caption" tone="muted" weight="600">
          {t("progress.rangeLabel")}
        </AppText>
        <Segmented
          kind="choice"
          label={t("progress.rangeLabel")}
          options={RANGE_KEYS.map((key) => ({ value: key, label: t(`progress.range.${key}` as TranslationKey) }))}
          value={rangeKey}
          onChange={setRangeKey}
        />
      </View>
      {offline ? <OfflineNote /> : null}

      {checkInsQuery.isError && !checkInsQuery.data ? (
        <ErrorState onRetry={() => void checkInsQuery.refetch()} retrying={checkInsQuery.isFetching} />
      ) : (
        <>
          <View style={styles.figures}>
            <View style={styles.figureRow}>
              <Figure
                icon={{ ios: "calendar.badge.checkmark", android: "event_available", web: "event_available" }}
                tone="primary"
                label={t("progress.summary.checkIns")}
                loading={checkInsQuery.isPending}
              >
                {checkInDays
                  ? figureText(String(checkInDays), fill(t("progress.summary.checkInsOf"), { total: range.days }))
                  : figureEmpty(t("progress.summary.noCheckIns"), {
                      label: t("dashboard.action.checkIn"),
                      onPress: () => router.push("/check-in"),
                    })}
              </Figure>
              <Figure
                icon={{ ios: "face.smiling", android: "mood", web: "mood" }}
                tone="chart-4"
                label={t("progress.summary.mood")}
                loading={checkInsQuery.isPending}
              >
                {avgMood === null
                  ? figureEmpty(t("progress.summary.noCheckIns"))
                  : figureText(moodName(avgMood), fill(t("progress.summary.moodFrom"), { count: checkIns.length }))}
              </Figure>
            </View>
            <View style={styles.figureRow}>
              <Figure
                icon={{ ios: "flame.fill", android: "local_fire_department", web: "local_fire_department" }}
                tone="chart-2"
                label={t("progress.summary.urge")}
                loading={checkInsQuery.isPending}
              >
                {avgUrge === null
                  ? figureEmpty(t("progress.summary.noCheckIns"))
                  : figureText(
                      `${numberFormat.format(avgUrge)}/10`,
                      maxUrge === null ? undefined : fill(t("progress.summary.urgeMax"), { max: maxUrge }),
                    )}
              </Figure>
              <Figure
                icon={{ ios: "target", android: "track_changes", web: "track_changes" }}
                tone="success"
                label={t("progress.summary.goals")}
                loading={completionsQuery.isPending}
              >
                {goalDays
                  ? figureText(String(goalDays), t("progress.summary.goalsCaption"))
                  : figureEmpty(t("progress.summary.noGoals"), {
                      label: t("progress.openGoals"),
                      onPress: () => router.push(recoveryTab("goals")),
                    })}
              </Figure>
            </View>
          </View>

          <Card title={t("progress.moodTitle")} hint={`${t("progress.moodHint")} ${t("mobile.progress.chartHint")}`}>
            {checkInsQuery.isPending ? (
              <LoadingState compact />
            ) : moodTable ? (
              <TrendTable
                headers={[t("progress.table.date"), t("progress.chart.mood"), t("progress.chart.urge")]}
                rows={tableRows([moodPoints, urgePoints], [moodName, urgeText])}
              />
            ) : (
              <View style={styles.charts}>
                <TrendChart
                  title={t("progress.chart.mood")}
                  summary={average(avgMood, moodName)}
                  points={moodPoints}
                  kind="line"
                  color={colors["chart-4"]}
                  format={moodName}
                  labelOf={axisLabel}
                  tipOf={tipLabel}
                  domain={[1, 5]}
                  ticks={[1, 2, 3, 4, 5]}
                  tickFormat={(v) => moodAt(v)?.emoji ?? String(v)}
                  emptyText={t("progress.chart.noData")}
                />
                <TrendChart
                  title={t("progress.chart.urge")}
                  summary={average(avgUrge, urgeText)}
                  points={urgePoints}
                  kind="bar"
                  color={colors["chart-2"]}
                  format={urgeText}
                  labelOf={axisLabel}
                  tipOf={tipLabel}
                  domain={[0, 10]}
                  ticks={[0, 5, 10]}
                  emptyText={t("progress.chart.noData")}
                />
              </View>
            )}
            {checkIns.length > 0 ? tableToggle(moodTable, setMoodTable) : null}
          </Card>
        </>
      )}

      <Card title={t("progress.healthTitle")} hint={t("progress.healthHint")}>
        {healthQuery.isPending ? (
          <LoadingState compact />
        ) : healthQuery.isError && !healthQuery.data ? (
          <ErrorState onRetry={() => void healthQuery.refetch()} retrying={healthQuery.isFetching} />
        ) : !hasHealth ? (
          <View style={[styles.emptyBox, { borderColor: colors.border }]}>
            <AppText weight="600" style={styles.center}>
              {t("progress.healthEmpty")}
            </AppText>
            <AppText tone="muted" style={styles.center}>
              {t("progress.healthEmptyHint")}
            </AppText>
            <Button
              variant="outline"
              label={t("progress.openWearables")}
              accessibilityHint={t("mobile.opensWebsite")}
              onPress={() => openOnWeb("/wearables")}
            />
          </View>
        ) : healthTable ? (
          <TrendTable
            headers={[
              t("progress.table.date"),
              t("progress.chart.sleep"),
              t("progress.chart.heart"),
              t("progress.chart.steps"),
            ]}
            rows={tableRows([sleepPoints, heartPoints, stepsPoints], [sleepText, heartText, stepsText])}
          />
        ) : (
          <View style={styles.charts}>
            <TrendChart
              title={t("progress.chart.sleep")}
              summary={average(mean(sleepPoints.map((p) => p.value)), sleepText)}
              points={sleepPoints}
              kind="line"
              color={colors["chart-5"]}
              format={sleepText}
              labelOf={axisLabel}
              tipOf={tipLabel}
              emptyText={t("progress.chart.noData")}
            />
            <TrendChart
              title={t("progress.chart.heart")}
              summary={average(mean(heartPoints.map((p) => p.value)), heartText)}
              points={heartPoints}
              kind="line"
              color={colors["chart-1"]}
              format={heartText}
              labelOf={axisLabel}
              tipOf={tipLabel}
              domain="padded"
              emptyText={t("progress.chart.noData")}
            />
            <TrendChart
              title={t("progress.chart.steps")}
              summary={average(mean(stepsPoints.map((p) => p.value)), stepsText)}
              points={stepsPoints}
              kind="bar"
              color={colors["chart-3"]}
              format={stepsText}
              labelOf={axisLabel}
              tipOf={tipLabel}
              tickFormat={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
              emptyText={t("progress.chart.noData")}
            />
          </View>
        )}
        {hasHealth && !healthQuery.isPending ? tableToggle(healthTable, setHealthTable) : null}
      </Card>

      <Card title={t("progress.patternsTitle")} hint={t("progress.patternsHint")}>
        <MonthCalendar relapses={relapses} />
      </Card>

      <Card title={t("progress.relapsesTitle")} hint={t("progress.relapsesHint")}>
        {relapses.length === 0 ? (
          <View style={[styles.emptyBox, { borderColor: colors.border }]}>
            <AppText tone="muted" style={styles.center}>
              {t("progress.noRelapses")}
            </AppText>
          </View>
        ) : (
          <View style={styles.relapses}>
            {shownRelapses.map((r) => (
              <View
                key={r.id}
                style={[
                  styles.relapse,
                  { borderColor: `${colors.destructive}40`, backgroundColor: `${colors.destructive}0d` },
                ]}
              >
                <AppText weight="600">{longDate.format(new Date(r.relapse_date))}</AppText>
                {r.notes ? <AppText tone="muted">{r.notes}</AppText> : null}
                {r.triggers && r.triggers.length > 0 ? (
                  <View style={styles.chips}>
                    {r.triggers.map((trigger) => (
                      <View key={trigger} style={[styles.chip, { backgroundColor: `${colors.destructive}1a` }]}>
                        <AppText variant="caption" style={{ color: colors.destructive }}>
                          {trigger}
                        </AppText>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ))}
            {relapses.length > RELAPSES_SHOWN ? (
              <Button
                variant="outline"
                label={
                  allRelapses
                    ? t("progress.showFewer")
                    : fill(t("progress.showAllRelapses"), { count: relapses.length })
                }
                onPress={() => setAllRelapses(!allRelapses)}
              />
            ) : null}
          </View>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing.lg },
  filter: { gap: spacing.sm },
  figures: { gap: spacing.md },
  figureRow: { flexDirection: "row", gap: spacing.md },
  figureBody: { gap: spacing.sm },
  charts: { gap: spacing.lg },
  toggle: { alignSelf: "flex-end" },
  emptyBox: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.sm,
    alignItems: "center",
  },
  center: { textAlign: "center" },
  relapses: { gap: spacing.sm },
  relapse: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginTop: spacing.xs },
  chip: { borderRadius: 999, paddingHorizontal: spacing.sm, paddingVertical: 2 },
});

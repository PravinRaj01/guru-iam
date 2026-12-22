// Progress (#128): one range filter, then Summary, Mood and urges, Health
// trends and Patterns. Every chart has one series and one axis; each chart
// region can switch to a table.
import { useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, Flame, LineChart as LineChartIcon, Smile, Table2, Target } from "lucide-react";
import { EmptyState } from "@/components/blocks/EmptyState";
import { SegmentedIndicator } from "@/components/blocks/SegmentedIndicator";
import { ErrorState } from "@/components/blocks/ErrorState";
import { MetricCard } from "@/components/blocks/MetricCard";
import { Section } from "@/components/blocks/Section";
import { PageHeader } from "@/components/layout/PageHeader";
import { MonthCalendar } from "@/components/progress/MonthCalendar";
import { TrendChart, TrendTable } from "@/components/progress/TrendChart";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { dateLocales, fill, type TranslationKey } from "@/i18n";
import { MOODS, moodScore } from "@/lib/mood";
import { averageSeries, inRange, mean, RANGE_KEYS, rangeFor, type Point, type RangeKey } from "@/lib/progress";
import { segmentedActive, segmentedColumns, segmentedItem, segmentedList } from "@/lib/segmented";
import { cn } from "@/lib/utils";
import { listGoalCompletions } from "@/services/goalsService";
import { listCheckIns, listRelapses } from "@/services/recoveryService";
import { listBiometricLogs, type BiometricLog } from "@/services/wearablesService";

const RELAPSES_SHOWN = 3;

/** When a reading was taken: the device time if it has one. */
const logTime = (l: BiometricLog) => l.logged_at ?? l.created_at;

const ChartSkeleton = () => <Skeleton className="h-52 w-full rounded-lg" />;

const Progress = () => {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const userId = user?.id;
  const locale = dateLocales[language];

  const [params, setParams] = useSearchParams();
  const asked = params.get("range");
  const rangeKey: RangeKey = RANGE_KEYS.includes(asked as RangeKey) ? (asked as RangeKey) : "30d";
  const range = useMemo(() => rangeFor(rangeKey), [rangeKey]);
  const since = range.start.toISOString();
  const until = range.end.toISOString();

  const rangeRef = useRef<HTMLDivElement>(null);
  const [moodTable, setMoodTable] = useState(false);
  const [healthTable, setHealthTable] = useState(false);
  const [allRelapses, setAllRelapses] = useState(false);

  const checkInsQuery = useQuery({
    queryKey: ["check-ins", userId, "progress", rangeKey],
    queryFn: () => listCheckIns({ since, until, order: "asc" }),
    enabled: !!userId,
  });
  const healthQuery = useQuery({
    queryKey: ["biometric-logs", userId, "progress", rangeKey],
    queryFn: () => listBiometricLogs({ since, until, order: "asc" }),
    enabled: !!userId,
  });
  // The same raw list the Dashboard and Goals read, so it's fetched once.
  const completionsQuery = useQuery({
    queryKey: ["goal-completions", userId],
    queryFn: listGoalCompletions,
    enabled: !!userId,
  });
  const relapsesQuery = useQuery({
    queryKey: ["relapses", userId],
    queryFn: () => listRelapses(),
    enabled: !!userId,
  });

  const checkIns = useMemo(() => checkInsQuery.data ?? [], [checkInsQuery.data]);
  const logs = useMemo(() => healthQuery.data ?? [], [healthQuery.data]);
  const relapses = relapsesQuery.data ?? [];

  // Formatting -------------------------------------------------------------
  const dayLabel = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const numberFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const longDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" });
  const axisLabel = (p: Point) => dayLabel.format(p.date);
  const tipLabel = (p: Point) => (range.weekly ? fill(t("progress.chart.week"), { date: dayLabel.format(p.date) }) : dayLabel.format(p.date));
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
  const moodPoints = useMemo(() => averageSeries(checkIns, range, (c) => c.created_at, (c) => moodScore(c.mood)), [checkIns, range]);
  const urgePoints = useMemo(() => averageSeries(checkIns, range, (c) => c.created_at, (c) => c.urge_intensity), [checkIns, range]);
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
    <Button variant="ghost" size="sm" className="min-h-10 text-muted-foreground" onClick={() => set(!on)}>
      {on ? <LineChartIcon className="mr-2 h-4 w-4" aria-hidden /> : <Table2 className="mr-2 h-4 w-4" aria-hidden />}
      {on ? t("progress.showCharts") : t("progress.showTable")}
    </Button>
  );

  const hasHealth = logs.some((l) => l.sleep_hours !== null || l.heart_rate !== null || l.steps !== null);
  const shownRelapses = allRelapses ? relapses : relapses.slice(0, RELAPSES_SHOWN);

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PageHeader title={t("progress.title")} subtitle={t("hint.progress")} />

      <div className="mx-auto w-full max-w-6xl space-y-4 px-4 pb-6 pt-4 sm:space-y-6">
        {/* One filter row above everything it changes. */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
          <p id="progress-range" className="text-sm font-medium text-muted-foreground">
            {t("progress.rangeLabel")}
          </p>
          <div ref={rangeRef} role="group" aria-labelledby="progress-range" className={cn(segmentedList, "sm:w-104")} style={segmentedColumns(RANGE_KEYS.length)}>
            <SegmentedIndicator listRef={rangeRef} active={rangeKey} />
            {RANGE_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={rangeKey === key}
                onClick={() => setParams({ range: key }, { replace: true })}
                className={cn(segmentedItem, rangeKey === key && segmentedActive)}
              >
                {t(`progress.range.${key}` as TranslationKey)}
              </button>
            ))}
          </div>
        </div>

        {checkInsQuery.isError ? (
          <ErrorState onRetry={() => checkInsQuery.refetch()} retrying={checkInsQuery.isFetching} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              <MetricCard
                icon={CalendarCheck}
                tone="teal"
                label={t("progress.summary.checkIns")}
                loading={checkInsQuery.isLoading}
                value={checkInDays || null}
                caption={fill(t("progress.summary.checkInsOf"), { total: range.days })}
                empty={{ message: t("progress.summary.noCheckIns"), action: { label: t("dashboard.action.checkIn"), to: "/check-in" } }}
              />
              <MetricCard
                icon={Smile}
                tone="rose"
                label={t("progress.summary.mood")}
                loading={checkInsQuery.isLoading}
                value={avgMood === null ? null : moodName(avgMood)}
                caption={fill(t("progress.summary.moodFrom"), { count: checkIns.length })}
                empty={{ message: t("progress.summary.noCheckIns") }}
              />
              <MetricCard
                icon={Flame}
                tone="coral"
                label={t("progress.summary.urge")}
                loading={checkInsQuery.isLoading}
                value={avgUrge === null ? null : numberFormat.format(avgUrge)}
                unit="/10"
                caption={maxUrge === null ? undefined : fill(t("progress.summary.urgeMax"), { max: maxUrge })}
                empty={{ message: t("progress.summary.noCheckIns") }}
              />
              <MetricCard
                icon={Target}
                tone="green"
                label={t("progress.summary.goals")}
                loading={completionsQuery.isLoading}
                value={goalDays || null}
                caption={t("progress.summary.goalsCaption")}
                to="/goals"
                empty={{ message: t("progress.summary.noGoals"), action: { label: t("progress.openGoals"), to: "/goals" } }}
              />
            </div>

            <Section title={t("progress.moodTitle")} description={t("progress.moodHint")}>
              {checkInsQuery.isLoading ? (
                <div className="grid gap-6 lg:grid-cols-2">
                  <ChartSkeleton />
                  <ChartSkeleton />
                </div>
              ) : moodTable ? (
                <TrendTable
                  caption={t("progress.moodTitle")}
                  headers={[t("progress.table.date"), t("progress.chart.mood"), t("progress.chart.urge")]}
                  rows={tableRows([moodPoints, urgePoints], [moodName, urgeText])}
                />
              ) : (
                <div className="grid gap-6 lg:grid-cols-2">
                  <TrendChart
                    title={t("progress.chart.mood")}
                    summary={average(avgMood, moodName)}
                    points={moodPoints}
                    kind="line"
                    colorVar="--chart-4"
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
                    colorVar="--chart-2"
                    format={urgeText}
                    labelOf={axisLabel}
                    tipOf={tipLabel}
                    domain={[0, 10]}
                    ticks={[0, 5, 10]}
                    emptyText={t("progress.chart.noData")}
                  />
                </div>
              )}
              {checkIns.length > 0 && <div className="mt-3 flex justify-end">{tableToggle(moodTable, setMoodTable)}</div>}
            </Section>
          </>
        )}

        <Section title={t("progress.healthTitle")} description={t("progress.healthHint")}>
          {healthQuery.isLoading ? (
            <div className="grid gap-6 lg:grid-cols-3">
              <ChartSkeleton />
              <ChartSkeleton />
              <ChartSkeleton />
            </div>
          ) : healthQuery.isError ? (
            <ErrorState onRetry={() => healthQuery.refetch()} retrying={healthQuery.isFetching} />
          ) : !hasHealth ? (
            <EmptyState
              title={t("progress.healthEmpty")}
              description={t("progress.healthEmptyHint")}
              action={{ label: t("progress.openWearables"), to: "/wearables" }}
            />
          ) : healthTable ? (
            <TrendTable
              caption={t("progress.healthTitle")}
              headers={[t("progress.table.date"), t("progress.chart.sleep"), t("progress.chart.heart"), t("progress.chart.steps")]}
              rows={tableRows([sleepPoints, heartPoints, stepsPoints], [sleepText, heartText, stepsText])}
            />
          ) : (
            <div className="grid gap-6 lg:grid-cols-3">
              <TrendChart
                title={t("progress.chart.sleep")}
                summary={average(mean(sleepPoints.map((p) => p.value)), sleepText)}
                points={sleepPoints}
                kind="line"
                colorVar="--chart-5"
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
                colorVar="--chart-1"
                format={heartText}
                labelOf={axisLabel}
                tipOf={tipLabel}
                domain={["dataMin - 5", "dataMax + 5"]}
                emptyText={t("progress.chart.noData")}
              />
              <TrendChart
                title={t("progress.chart.steps")}
                summary={average(mean(stepsPoints.map((p) => p.value)), stepsText)}
                points={stepsPoints}
                kind="bar"
                colorVar="--chart-3"
                format={stepsText}
                labelOf={axisLabel}
                tipOf={tipLabel}
                tickFormat={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                emptyText={t("progress.chart.noData")}
              />
            </div>
          )}
          {hasHealth && !healthQuery.isLoading && <div className="mt-3 flex justify-end">{tableToggle(healthTable, setHealthTable)}</div>}
        </Section>

        <div className="grid grid-cols-1 items-start gap-4 sm:gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <Section title={t("progress.patternsTitle")} description={t("progress.patternsHint")}>
            <MonthCalendar userId={userId} relapses={relapses} />
          </Section>

          <Section title={t("progress.relapsesTitle")} description={t("progress.relapsesHint")}>
            {relapses.length === 0 ? (
              <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">{t("progress.noRelapses")}</p>
            ) : (
              <div className="space-y-3">
                <ul className="space-y-2">
                  {shownRelapses.map((r) => (
                    <li key={r.id} className="rounded-lg border border-destructive/25 bg-destructive/5 p-3 text-sm">
                      <p className="font-medium">{longDate.format(new Date(r.relapse_date))}</p>
                      {r.notes && <p className="mt-1 break-words text-muted-foreground">{r.notes}</p>}
                      {r.triggers && r.triggers.length > 0 && (
                        <ul className="mt-2 flex flex-wrap gap-1">
                          {r.triggers.map((trigger) => (
                            <li key={trigger} className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs text-destructive">
                              {trigger}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
                {relapses.length > RELAPSES_SHOWN && (
                  <Button variant="outline" className="min-h-10 w-full" aria-expanded={allRelapses} onClick={() => setAllRelapses(!allRelapses)}>
                    {allRelapses ? t("progress.showFewer") : fill(t("progress.showAllRelapses"), { count: relapses.length })}
                  </Button>
                )}
              </div>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
};

export default Progress;

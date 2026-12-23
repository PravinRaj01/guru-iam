// Wearables (#128): the device connection, your latest readings as cards, a
// form to add a reading by hand (saved, then read against your week), and the
// last seven readings.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, AlertTriangle, Brain, Footprints, Heart, Moon, TrendingUp, Watch } from "lucide-react";
import { EmptyState } from "@/components/blocks/EmptyState";
import { ErrorState } from "@/components/blocks/ErrorState";
import { MetricCard, type MetricTone } from "@/components/blocks/MetricCard";
import { Section } from "@/components/blocks/Section";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { GoogleHealthCard } from "@/components/wearables/GoogleHealthCard";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { dateLocales, fill, type TranslationKey } from "@guru/shared/i18n";
import { cn } from "@/lib/utils";
import { analyzeBiometrics, type BiometricsAnalysis } from "@guru/shared/api/aiService";
import { createBiometricLog, listBiometricLogs, type BiometricLog, type BiometricReading } from "@guru/shared/api/wearablesService";

type Field = "sleep_hours" | "heart_rate" | "steps" | "stress_level";

/** The four cards, in the Progress page's colours for the same readings. */
const CARDS: { field: Field; icon: typeof Moon; tone: MetricTone; label: TranslationKey; unit?: TranslationKey }[] = [
  { field: "sleep_hours", icon: Moon, tone: "violet", label: "wearables.sleep", unit: "wearables.unit.hours" },
  { field: "heart_rate", icon: Heart, tone: "coral", label: "wearables.heartRate", unit: "wearables.unit.bpm" },
  { field: "steps", icon: Footprints, tone: "blue", label: "wearables.steps" },
  { field: "stress_level", icon: Brain, tone: "amber", label: "wearables.stress", unit: "wearables.unit.outOf10" },
];

// Stress is only sent once the slider has moved, so an untouched form doesn't
// record a 5 the person never gave.
const EMPTY_FORM = { heart_rate: "", sleep_hours: "", steps: "", hrv: "", stress_level: [5], stress_set: false };

const SOURCES: Record<string, TranslationKey> = {
  google_health: "wearables.source.googleHealth",
  fitbit: "wearables.source.fitbit",
};

const RISK: Record<BiometricsAnalysis["risk_level"], { label: TranslationKey; className: string }> = {
  low: { label: "wearables.risk.low", className: "bg-success/15 text-success" },
  medium: { label: "wearables.risk.medium", className: "bg-warning/20 text-warning-strong" },
  high: { label: "wearables.risk.high", className: "bg-destructive/15 text-destructive" },
};

export default function WearableData() {
  const { t, language } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const locale = dateLocales[language];
  const numberFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const dayFormat = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" });
  const dateOf = (log: BiometricLog) => dayFormat.format(new Date(log.logged_at ?? log.created_at));

  const [form, setForm] = useState(EMPTY_FORM);
  const [analysis, setAnalysis] = useState<BiometricsAnalysis | null>(null);
  // One click saves the reading, then asks for its analysis.
  const [stage, setStage] = useState<"saving" | "analysing" | null>(null);

  const logsQuery = useQuery({
    queryKey: ["biometric-logs"],
    queryFn: () => listBiometricLogs({ limit: 7 }),
  });
  const logs = logsQuery.data ?? [];

  const submit = useMutation({
    // Saves the reading, then reads it against the week. A failed analysis
    // doesn't undo the save: the reading is kept and the toast says so.
    mutationFn: async (reading: BiometricReading) => {
      setStage("saving");
      setAnalysis(null); // an earlier reading's analysis no longer applies
      const log = await createBiometricLog(reading);
      for (const key of ["biometric-logs", "health-status-biometrics", "biometric-trends"]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
      setStage("analysing");
      try {
        // from_ai false means every model failed and a fixed answer stood in:
        // keep the reading, skip an analysis that would contradict itself.
        const result = await analyzeBiometrics(log.id);
        return result.from_ai ? { analysis: result.analysis, analysed: true } : { analysis: null, analysed: false };
      } catch {
        return { analysis: null, analysed: false };
      }
    },
    onSettled: () => setStage(null),
    onSuccess: ({ analysis: result, analysed }) => {
      setAnalysis(result);
      toast(
        analysed
          ? { title: t("wearables.saved"), description: t("wearables.savedHint") }
          : { title: t("wearables.saved"), description: t("wearables.savedNoAnalysisHint") },
      );
      setForm(EMPTY_FORM);
    },
    onError: () => {
      toast({ title: t("wearables.saveFailed"), description: t("wearables.saveFailedHint"), variant: "destructive" });
    },
  });

  const toNumber = (value: string, parse: (v: string) => number) => (value.trim() ? parse(value) : null);
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submit.mutate({
      heart_rate: toNumber(form.heart_rate, (v) => parseInt(v, 10)),
      sleep_hours: toNumber(form.sleep_hours, parseFloat),
      steps: toNumber(form.steps, (v) => parseInt(v, 10)),
      hrv: toNumber(form.hrv, (v) => parseInt(v, 10)),
      stress_level: form.stress_set ? form.stress_level[0] : null,
    });
  };

  /** The newest reading that has this field, and the field over the week, oldest first. */
  const latest = (field: Field) => {
    const withValue = logs.filter((log) => log[field] !== null);
    return { log: withValue[0], points: withValue.map((log) => log[field] as number).reverse() };
  };

  const inputs: { id: "heart_rate" | "sleep_hours" | "steps" | "hrv"; icon: typeof Moon; ink: string; label: TranslationKey; placeholder: string; step?: string }[] = [
    { id: "sleep_hours", icon: Moon, ink: "text-chart-5", label: "wearables.form.sleep", placeholder: "7.5", step: "0.5" },
    { id: "heart_rate", icon: Heart, ink: "text-chart-2", label: "wearables.form.heartRate", placeholder: "72" },
    { id: "steps", icon: Footprints, ink: "text-chart-3", label: "wearables.form.steps", placeholder: "8000" },
    { id: "hrv", icon: TrendingUp, ink: "text-brand", label: "wearables.form.hrv", placeholder: "45" },
  ];

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PageHeader title={t("nav.wearables")} subtitle={t("hint.wearables")} />

      <div className="mx-auto w-full max-w-6xl space-y-4 px-4 pb-6 pt-4 sm:space-y-6">
        <GoogleHealthCard />

        <Section title={t("wearables.latestTitle")} description={t("wearables.latestHint")}>
          {logsQuery.isError ? (
            <ErrorState onRetry={() => logsQuery.refetch()} retrying={logsQuery.isFetching} />
          ) : (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {CARDS.map(({ field, icon, tone, label, unit }) => {
                const { log, points } = latest(field);
                const value = log?.[field];
                return (
                  <MetricCard
                    key={field}
                    icon={icon}
                    tone={tone}
                    label={t(label)}
                    loading={logsQuery.isLoading}
                    value={value === null || value === undefined ? null : numberFormat.format(value)}
                    unit={unit ? t(unit) : undefined}
                    caption={log ? fill(t("wearables.from"), { date: dateOf(log) }) : undefined}
                    trend={{ kind: "sparkline", points, format: (v) => numberFormat.format(v) }}
                    empty={{ message: t("wearables.noReading") }}
                  />
                );
              })}
            </div>
          )}
        </Section>

        <Section title={t("wearables.addTitle")} description={t("wearables.addHint")}>
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {inputs.map(({ id, icon: Icon, ink, label, placeholder, step }) => (
                <div key={id} className="space-y-2">
                  <Label htmlFor={id} className="flex items-center gap-2">
                    <Icon className={cn("h-4 w-4", ink)} aria-hidden />
                    {t(label)}
                  </Label>
                  <Input
                    id={id}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step={step}
                    placeholder={placeholder}
                    value={form[id]}
                    onChange={(e) => setForm({ ...form, [id]: e.target.value })}
                  />
                </div>
              ))}
            </div>

            <div className="space-y-3">
              <Label className="flex items-center gap-2">
                <Brain className="h-4 w-4 text-warning-strong" aria-hidden />
                {form.stress_set ? fill(t("wearables.form.stress"), { value: form.stress_level[0] }) : t("wearables.form.stressUnset")}
              </Label>
              <Slider
                value={form.stress_level}
                onValueChange={(value) => setForm({ ...form, stress_level: value, stress_set: true })}
                min={1}
                max={10}
                step={1}
                thumbLabel={t("wearables.stress")}
              />
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>{t("wearables.form.calm")}</span>
                <span>{t("wearables.form.tense")}</span>
              </div>
            </div>

            <Button type="submit" className="w-full sm:w-auto" disabled={submit.isPending}>
              {stage === "saving"
                ? t("wearables.form.saving")
                : stage === "analysing"
                  ? t("wearables.form.analysing")
                  : t("wearables.form.submit")}
            </Button>
          </form>

          {analysis && (
            <div className="mt-5 space-y-4 rounded-lg border border-primary/30 bg-linear-to-br from-primary/5 to-transparent p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 font-semibold">
                  <Activity className="h-4 w-4 text-primary" aria-hidden />
                  {t("wearables.analysisTitle")}
                </h3>
                <Badge variant="outline" className={cn("border-transparent", RISK[analysis.risk_level ?? "low"].className)}>
                  {t(RISK[analysis.risk_level ?? "low"].label)}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">{t("wearables.analysisHint")}</p>
              {analysis.insights?.length > 0 && (
                <ul className="space-y-2">
                  {analysis.insights.map((insight, i) => (
                    <li key={i} className="flex items-start gap-2 rounded-lg bg-muted/50 p-3">
                      {insight.severity === "high" ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
                      ) : (
                        <Activity className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                      )}
                      <div>
                        <p className="font-medium">{insight.title}</p>
                        <p className="text-sm text-muted-foreground">{insight.description}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {analysis.recommendations?.length > 0 && (
                <div>
                  <p className="mb-2 text-sm font-medium">{t("wearables.tryThis")}</p>
                  <ul className="list-disc space-y-1 pl-5 text-sm marker:text-primary">
                    {analysis.recommendations.map((rec, i) => (
                      <li key={i}>{rec}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Section>

        <Section title={t("wearables.historyTitle")} description={t("wearables.historyHint")}>
          {logsQuery.isError ? (
            <ErrorState onRetry={() => logsQuery.refetch()} retrying={logsQuery.isFetching} />
          ) : !logsQuery.isLoading && logs.length === 0 ? (
            <EmptyState icon={Watch} title={t("wearables.historyEmpty")} description={t("wearables.historyEmptyHint")} />
          ) : (
            <ul className="divide-y">
              {logs.map((log) => (
                <li key={log.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:gap-4">
                  <div className="flex items-center gap-2 sm:w-56 sm:shrink-0">
                    <span className="text-sm font-medium">{dateOf(log)}</span>
                    <Badge variant="outline" className="text-xs font-normal">
                      {t(SOURCES[log.source ?? ""] ?? "wearables.source.manual")}
                    </Badge>
                  </div>
                  <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                    {CARDS.map(({ field, icon: Icon, label, unit }) =>
                      log[field] === null ? null : (
                        <div key={field} className="flex items-center gap-1.5">
                          <dt>
                            <Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                            <span className="sr-only">{t(label)}</span>
                          </dt>
                          <dd className="tabular-nums">
                            {numberFormat.format(log[field] as number)}
                            {unit && <span className="ml-0.5 text-muted-foreground">{t(unit)}</span>}
                          </dd>
                        </div>
                      ),
                    )}
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}

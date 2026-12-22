import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Activity, AlertTriangle, CheckCircle2, Clock, ThumbsDown, ThumbsUp } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiClient } from "@/services/apiClient";
import { useInterventionsRealtime } from "@/hooks/useAdminRealtime";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { RangeFilter } from "@/components/admin/RangeFilter";
import { MetricCard } from "@/components/blocks/MetricCard";
import { RankedBars } from "@/components/blocks/RankedBars";
import { Section } from "@/components/blocks/Section";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { rangeText, type Range } from "@/lib/adminRange";
import { cn } from "@/lib/utils";

/**
 * Interventions (#133): when the coach reached out first, what set it off and
 * whether it helped. The date range scopes everything under it. The server
 * sends totals and the latest 20 without any message or member.
 */

interface AdminInterventionsReport {
  total: number;
  acknowledged: number;
  helpful: number;
  not_helpful: number;
  no_feedback: number;
  avg_minutes_to_acknowledge: number;
  avg_risk_score: number;
  risk_distribution: { label: string; count: number }[];
  per_day: { day: string; count: number }[];
  by_type: { name: string; count: number }[];
  by_action: { name: string; count: number }[];
  recent: {
    id: string;
    trigger_type: string;
    risk_score: number | null;
    was_acknowledged: boolean;
    was_helpful: boolean | null;
    action_taken: string | null;
    created_at: string;
  }[];
}

const words = (name: string) => name.replace(/_/g, " ");
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function Interventions() {
  useInterventionsRealtime();
  const [range, setRange] = useState<Range>(30);

  const { data: r, isLoading, isPlaceholderData } = useQuery({
    queryKey: ["admin-interventions-table", range],
    queryFn: () => {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const days = range ? `&days=${range}` : "";
      return apiClient.get<AdminInterventionsReport>(`/admin/interventions?tz=${encodeURIComponent(tz)}${days}`);
    },
    placeholderData: keepPreviousData,
  });

  const rate = (n: number) => (r && r.total > 0 ? `${Math.round((n / r.total) * 100)}%` : "0%");
  // `day` is a calendar date in the admin's zone: read it as local noon so it can't shift a day.
  const perDay = (r?.per_day ?? []).map((d) => ({
    label: new Date(`${d.day}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }),
    count: d.count,
  }));
  const period = rangeText(range);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <AdminPageHeader
        icon={Activity}
        title="Interventions"
        description="When the coach reached out first, what set it off and whether it helped. No messages or members are shown."
      />

      <RangeFilter value={range} onChange={setRange} />

      <div className={cn("space-y-6 transition-opacity", isPlaceholderData && "opacity-60")} aria-busy={isPlaceholderData}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <MetricCard icon={Activity} label="Interventions" value={r?.total.toLocaleString()} caption={`Over ${period}`} loading={isLoading} />
          <MetricCard icon={CheckCircle2} label="Opened" value={r ? rate(r.acknowledged) : undefined} caption={r ? `${r.acknowledged.toLocaleString()} opened` : undefined} loading={isLoading} tone="green" />
          <MetricCard icon={ThumbsUp} label="Found helpful" value={r ? rate(r.helpful) : undefined} caption={r ? `${r.helpful} helpful, ${r.not_helpful} not` : undefined} loading={isLoading} tone="blue" />
          <MetricCard icon={Clock} label="Time to open" value={r ? `${r.avg_minutes_to_acknowledge} min` : undefined} caption="On average" loading={isLoading} tone="violet" />
          <MetricCard icon={AlertTriangle} label="Average risk" value={r ? r.avg_risk_score.toFixed(2) : undefined} caption="Out of 1, where scored" loading={isLoading} tone="amber" />
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="Interventions per day" description={`Each bar is one day over ${range === null ? "the last 90 days" : period}.`} className="lg:col-span-2">
            {isLoading ? (
              <Skeleton className="h-48 w-full" />
            ) : (
              <ResponsiveContainer width="100%" height={192}>
                <BarChart data={perDay} margin={{ top: 4, right: 8, bottom: 0, left: -16 }}>
                  <CartesianGrid vertical={false} className="stroke-border" strokeDasharray="3 3" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} className="text-muted-foreground" interval="preserveStartEnd" minTickGap={24} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} className="text-muted-foreground" width={40} />
                  <Tooltip
                    cursor={{ fill: "hsl(var(--muted))" }}
                    contentStyle={{ backgroundColor: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                    formatter={(value: number) => [value.toLocaleString(), "Interventions"]}
                  />
                  <Bar dataKey="count" fill="hsl(var(--brand))" radius={[4, 4, 0, 0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Section>

          <Section title="What set it off" description="The signal behind each intervention, most common first.">
            <RankedBars items={(r?.by_type ?? []).map((t) => ({ name: words(t.name), value: t.count }))} shares emptyText="No interventions in this range." />
          </Section>

          <Section title="Risk scores" description={`How risky the moment looked, from 0 to 1. The coach checks in from ${CHECK_IN_RISK.toFixed(2)}; ${HIGH_RISK.toFixed(2)} and up is high.`}>
            <RankedBars ordered items={(r?.risk_distribution ?? []).map((b) => ({ name: b.label, value: b.count }))} emptyText="No scored interventions in this range." />
          </Section>

          <Section title="What members did next" description="The action taken after an intervention, the 6 most common." className="lg:col-span-2">
            <RankedBars items={(r?.by_action ?? []).map((a) => ({ name: words(a.name), value: a.count }))} shares emptyText="No interventions in this range." />
          </Section>
        </div>

        <Section title="Recent interventions" description="The latest 20 in this range, newest first.">
          {isLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : !r || r.recent.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No interventions in this range.</p>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th scope="col" className="py-2 pr-3 font-medium">When</th>
                      <th scope="col" className="py-2 pr-3 font-medium">Set off by</th>
                      <th scope="col" className="py-2 pr-3 font-medium">Risk</th>
                      <th scope="col" className="py-2 pr-3 font-medium">Opened</th>
                      <th scope="col" className="py-2 pr-3 font-medium">Feedback</th>
                      <th scope="col" className="py-2 font-medium">Next step</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {r.recent.map((iv) => (
                      <tr key={iv.id}>
                        <td className="whitespace-nowrap py-2.5 pr-3 text-muted-foreground">
                          <time dateTime={iv.created_at}>{when(iv.created_at)}</time>
                        </td>
                        <td className="py-2.5 pr-3 capitalize">{words(iv.trigger_type ?? "unknown")}</td>
                        <td className="py-2.5 pr-3">
                          <Risk score={iv.risk_score} />
                        </td>
                        <td className="py-2.5 pr-3">{iv.was_acknowledged ? "Yes" : "No"}</td>
                        <td className="py-2.5 pr-3">
                          <Feedback helpful={iv.was_helpful} />
                        </td>
                        <td className="py-2.5 capitalize text-muted-foreground">{iv.action_taken ? words(iv.action_taken) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ul className="space-y-2 md:hidden">
                {r.recent.map((iv) => (
                  <li key={iv.id} className="rounded-lg border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium capitalize">{words(iv.trigger_type ?? "unknown")}</span>
                      <Risk score={iv.risk_score} />
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      <time dateTime={iv.created_at}>{when(iv.created_at)}</time> · {iv.was_acknowledged ? "Opened" : "Not opened"}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <Feedback helpful={iv.was_helpful} />
                      {iv.action_taken && <span className="capitalize text-muted-foreground">{words(iv.action_taken)}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Section>
      </div>
    </div>
  );
}

// Risk scores run from 0 to 1. Keep in step with THRESHOLD and URGENT_SCORE in
// backend/app/services/ai/proactive.py (the bands come from them too).
const CHECK_IN_RISK = 0.4;
const HIGH_RISK = 0.7;

function Risk({ score }: { score: number | null }) {
  if (!score) return <span className="text-xs text-muted-foreground">—</span>;
  const high = score >= HIGH_RISK;
  return (
    <Badge variant={high ? "destructive" : "secondary"} className="gap-1 text-xs tabular-nums">
      {high && <AlertTriangle className="h-3 w-3" aria-hidden />}
      {score.toFixed(2)}
      {high && <span>high</span>}
    </Badge>
  );
}

function Feedback({ helpful }: { helpful: boolean | null }) {
  if (helpful === null) return <span className="text-xs text-muted-foreground">None</span>;
  return helpful ? (
    <span className="inline-flex items-center gap-1 text-xs text-success">
      <ThumbsUp className="h-3.5 w-3.5" aria-hidden /> Helpful
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs text-destructive">
      <ThumbsDown className="h-3.5 w-3.5" aria-hidden /> Not helpful
    </span>
  );
}

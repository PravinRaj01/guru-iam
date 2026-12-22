import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Activity, Bot, Clock, Coins, Gauge } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiClient } from "@/services/apiClient";
import { useAIAnalyticsRealtime } from "@/hooks/useAdminRealtime";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { RangeFilter } from "@/components/admin/RangeFilter";
import { rangeText, type Range } from "@/lib/adminRange";
import { MetricCard } from "@/components/blocks/MetricCard";
import { RankedBars } from "@/components/blocks/RankedBars";
import { Section } from "@/components/blocks/Section";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * AI analytics (#133): how the coach is used and how fast it answers. The last
 * 24 hours sit on top and always cover the last 24 hours; the date range below
 * scopes every figure, bar and the model table under it. The coach runs on
 * free tiers, so there's no cost estimate: the token counts are the real
 * figures.
 */

interface AdminAIAnalytics {
  total_calls: number;
  avg_latency_ms: number;
  p50_ms: number;
  p95_ms: number;
  p99_ms: number;
  calls_by_hour: { start: string; calls: number }[];
  calls_last_hour: number;
  calls_last_12h: number;
  calls_previous_12h: number;
  functions: { name: string; count: number }[];
  tools: { name: string; count: number }[];
  models: { model: string; calls: number; avg_latency_ms: number; tokens: number }[];
  input_tokens: number;
  output_tokens: number;
}

const ms = (value: number) => `${value.toLocaleString()} ms`;

export default function AIAnalytics() {
  useAIAnalyticsRealtime();
  const [range, setRange] = useState<Range>(30);

  const { data: a, isLoading, isPlaceholderData } = useQuery({
    queryKey: ["admin-ai-analytics-full", range],
    queryFn: () => apiClient.get<AdminAIAnalytics>(`/admin/ai/analytics${range ? `?days=${range}` : ""}`),
    // A new range keeps the old figures on screen, dimmed, until the new ones arrive.
    placeholderData: keepPreviousData,
  });

  const hours = (a?.calls_by_hour ?? []).map((h) => ({
    hour: `${new Date(h.start).getHours().toString().padStart(2, "0")}:00`,
    calls: h.calls,
  }));
  const trend = a && a.calls_previous_12h > 0 ? Math.round(((a.calls_last_12h - a.calls_previous_12h) / a.calls_previous_12h) * 100) : null;
  const period = rangeText(range);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <AdminPageHeader icon={Bot} title="AI analytics" description="How members use the AI coach and how fast it answers." />

      <Section
        title="Last 24 hours"
        description={
          a
            ? `${a.calls_last_hour.toLocaleString()} calls in the last hour.${
                trend === null ? "" : ` The last 12 hours had ${trend >= 0 ? `${trend}% more` : `${-trend}% fewer`} calls than the 12 before.`
              }`
            : "Calls per hour, whatever the date range below."
        }
      >
        {isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <ResponsiveContainer width="100%" height={192}>
            <AreaChart data={hours} margin={{ top: 4, right: 8, bottom: 0, left: -16 }}>
              <CartesianGrid vertical={false} className="stroke-border" strokeDasharray="3 3" />
              <XAxis dataKey="hour" tick={{ fontSize: 11 }} className="text-muted-foreground" interval="preserveStartEnd" minTickGap={24} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} className="text-muted-foreground" width={40} />
              <Tooltip
                cursor={{ stroke: "hsl(var(--border))" }}
                contentStyle={{ backgroundColor: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                formatter={(value: number) => [value.toLocaleString(), "Calls"]}
              />
              <Area type="monotone" dataKey="calls" stroke="hsl(var(--brand))" strokeWidth={2} fill="hsl(var(--brand) / 0.15)" />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </Section>

      <RangeFilter value={range} onChange={setRange} />

      <div className={cn("space-y-6 transition-opacity", isPlaceholderData && "opacity-60")} aria-busy={isPlaceholderData}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard icon={Activity} label="Calls" value={a?.total_calls.toLocaleString()} caption={`Over ${period}`} loading={isLoading} />
          <MetricCard icon={Clock} label="Typical response" value={a ? ms(a.p50_ms) : undefined} caption="Half of calls answer faster" loading={isLoading} tone="green" />
          <MetricCard icon={Gauge} label="Slowest 1 in 100" value={a ? ms(a.p99_ms) : undefined} caption="99th percentile" loading={isLoading} tone="amber" />
          <MetricCard
            icon={Coins}
            label="Tokens"
            value={a ? (a.input_tokens + a.output_tokens).toLocaleString() : undefined}
            caption={a ? `${a.input_tokens.toLocaleString()} in, ${a.output_tokens.toLocaleString()} out` : undefined}
            loading={isLoading}
            tone="violet"
          />
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="Response times" description={`How long calls took to answer over ${period}. Calls with no recorded time are left out.`}>
            <RankedBars
              ordered
              format={ms}
              items={a ? [
                { name: "Average", value: a.avg_latency_ms },
                { name: "Half answer within", value: a.p50_ms },
                { name: "19 in 20 within", value: a.p95_ms },
                { name: "99 in 100 within", value: a.p99_ms },
              ] : []}
              emptyText="No timed calls in this range."
            />
          </Section>

          <Section title="Calls by feature" description={`The 5 features that called the AI most over ${period}.`}>
            <RankedBars items={(a?.functions ?? []).map((f) => ({ name: f.name, value: f.count }))} shares emptyText="No calls in this range." />
          </Section>

          <Section title="Most used tools" description={`The tools the coach called most over ${period}.`}>
            <RankedBars items={(a?.tools ?? []).map((t) => ({ name: t.name, value: t.count }))} emptyText="The coach used no tools in this range." />
          </Section>

          <Section title="Models" description={`Which models answered over ${period}, most calls first.`}>
            {a && a.models.length > 0 ? (
              <div className="-mx-4 overflow-x-auto sm:mx-0">
                <table className="w-full min-w-[28rem] text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th scope="col" className="px-4 pb-2 font-medium sm:pl-0">Model</th>
                      <th scope="col" className="px-2 pb-2 text-right font-medium">Calls</th>
                      <th scope="col" className="px-2 pb-2 text-right font-medium">Average</th>
                      <th scope="col" className="px-4 pb-2 text-right font-medium sm:pr-0">Tokens</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {a.models.map((m) => (
                      <tr key={m.model}>
                        <td className="max-w-[16rem] truncate px-4 py-2 font-mono text-xs sm:pl-0" title={m.model}>{m.model}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{m.calls.toLocaleString()}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{ms(m.avg_latency_ms)}</td>
                        <td className="px-4 py-2 text-right tabular-nums sm:pr-0">{m.tokens.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">{isLoading ? "Loading…" : "No calls in this range."}</p>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}

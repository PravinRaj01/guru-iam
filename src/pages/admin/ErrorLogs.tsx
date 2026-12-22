import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, Clock, RefreshCw, Search, Wrench, XCircle } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiClient } from "@/services/apiClient";
import { useErrorLogsRealtime } from "@/hooks/useAdminRealtime";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { RangeFilter } from "@/components/admin/RangeFilter";
import { rangeStart, rangeText, type Range } from "@/lib/adminRange";
import { getSeverity, summarise, type AdminErrorLog, type Severity } from "@/lib/errorLogs";
import { MetricCard } from "@/components/blocks/MetricCard";
import { RankedBars } from "@/components/blocks/RankedBars";
import { Section } from "@/components/blocks/Section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Error logs (#133): the latest 500 failed AI calls, technical columns only.
 * One row of filters (date range, search, severity, feature) scopes every
 * figure, chart and the table under it. The table becomes cards on a phone.
 */

// Whole class names, so Tailwind sees them; each level also has its own icon and label.
const SEVERITY: Record<Severity, { tint: string; text: string; icon: typeof XCircle; label: string }> = {
  critical: { tint: "bg-destructive/15", text: "text-destructive", icon: XCircle, label: "Critical" },
  error: { tint: "bg-warning-strong/15", text: "text-warning-strong", icon: AlertCircle, label: "Error" },
  warning: { tint: "bg-warning/20", text: "text-warning-strong", icon: AlertTriangle, label: "Warning" },
};

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function ErrorLogs() {
  useErrorLogsRealtime();

  const [range, setRange] = useState<Range>(30);
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState<Severity | "all">("all");
  const [feature, setFeature] = useState("all");

  const { data: logs, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["admin-error-logs"],
    queryFn: () => apiClient.get<AdminErrorLog[]>("/admin/errors/recent?limit=500"),
  });

  const features = useMemo(() => [...new Set((logs ?? []).map((e) => e.function_name))].sort(), [logs]);

  const shown = useMemo(() => {
    const start = rangeStart(range);
    const query = search.trim().toLowerCase();
    return (logs ?? []).filter(
      (e) =>
        (!start || new Date(e.created_at) > start) &&
        (!query || e.error_message?.toLowerCase().includes(query) || e.function_name?.toLowerCase().includes(query)) &&
        (severity === "all" || getSeverity(e.error_message) === severity) &&
        (feature === "all" || e.function_name === feature),
    );
  }, [logs, range, search, severity, feature]);

  const stats = useMemo(() => summarise(shown, range), [shown, range]);
  const period = rangeText(range);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <AdminPageHeader
        icon={AlertTriangle}
        title="Error logs"
        description="The latest 500 failed AI calls: the feature, the model and the technical message, never what the member wrote."
        actions={
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "motion-safe:animate-spin" : ""}`} aria-hidden />
            Refresh
          </Button>
        }
      />

      {/* One row of filters; everything under it follows them. */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <RangeFilter value={range} onChange={setRange} className="lg:max-w-sm" />
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            aria-label="Search messages and features"
            placeholder="Search messages and features"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-h-11 pl-9"
          />
        </div>
        <div className="grid grid-cols-2 gap-3 lg:flex">
          <Select value={severity} onValueChange={(v) => setSeverity(v as Severity | "all")}>
            <SelectTrigger aria-label="Severity" className="min-h-11 lg:w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Every severity</SelectItem>
              {(Object.keys(SEVERITY) as Severity[]).map((s) => (
                <SelectItem key={s} value={s}>
                  {SEVERITY[s].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={feature} onValueChange={setFeature}>
            <SelectTrigger aria-label="Feature" className="min-h-11 lg:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Every feature</SelectItem>
              {features.map((fn) => (
                <SelectItem key={fn} value={fn}>
                  {fn}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard icon={AlertTriangle} label="Errors" value={shown.length.toLocaleString()} caption={`Over ${period}`} loading={isLoading} tone="rose" />
        <MetricCard icon={Clock} label="In the last 24 hours" value={stats.lastDay.toLocaleString()} loading={isLoading} tone="amber" />
        <MetricCard icon={XCircle} label="Critical" value={stats.critical.toLocaleString()} caption="Fatal errors and crashes" loading={isLoading} tone="coral" />
        <MetricCard icon={Wrench} label="Most affected feature" value={stats.byFeature[0]?.name ?? "None"} loading={isLoading} tone="violet" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Errors per day" description={`Each bar is one day over ${range === null ? "the last 90 days" : period}.`} className="lg:col-span-2">
          {isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <ResponsiveContainer width="100%" height={192}>
              <BarChart data={stats.perDay} margin={{ top: 4, right: 8, bottom: 0, left: -16 }}>
                <CartesianGrid vertical={false} className="stroke-border" strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} className="text-muted-foreground" interval="preserveStartEnd" minTickGap={24} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} className="text-muted-foreground" width={40} />
                <Tooltip
                  cursor={{ fill: "hsl(var(--muted))" }}
                  contentStyle={{ backgroundColor: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                  formatter={(value: number) => [value.toLocaleString(), "Errors"]}
                />
                <Bar dataKey="errors" fill="hsl(var(--destructive))" radius={[4, 4, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Section>

        <Section title="Errors by feature" description="Which features fail most, under the filters above.">
          <RankedBars items={stats.byFeature.slice(0, 7)} shares emptyText="No errors under these filters." />
        </Section>

        <Section title="Common messages" description="Errors grouped by how their message starts.">
          <RankedBars items={stats.messages} emptyText="No errors under these filters." />
        </Section>
      </div>

      <Section title="Error log" description={`${shown.length.toLocaleString()} of ${(logs?.length ?? 0).toLocaleString()} errors, newest first.`}>
        {isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No errors under these filters.</p>
        ) : (
          <>
            {/* From md up: a table to scan and compare. */}
            <div className="hidden max-h-[32rem] overflow-auto md:block">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-card">
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 font-medium">Severity</th>
                    <th scope="col" className="py-2 pr-3 font-medium">When</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Feature</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Model</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Took</th>
                    <th scope="col" className="py-2 font-medium">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {shown.map((e) => (
                    <tr key={e.id} className="align-top">
                      <td className="py-2.5 pr-3">
                        <SeverityLabel message={e.error_message} />
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-muted-foreground">
                        <time dateTime={e.created_at}>{when(e.created_at)}</time>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{e.function_name}</td>
                      <td className="max-w-[10rem] truncate py-2.5 pr-3 font-mono text-xs text-muted-foreground" title={e.model_used ?? undefined}>
                        {e.model_used ?? "—"}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums text-muted-foreground">
                        {e.response_time_ms ? `${e.response_time_ms.toLocaleString()} ms` : "—"}
                      </td>
                      <td className="py-2.5 font-mono text-xs [overflow-wrap:anywhere]">{e.error_message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* On a phone: one card per error. */}
            <ul className="max-h-[32rem] space-y-2 overflow-auto md:hidden">
              {shown.map((e) => (
                <li key={e.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <SeverityLabel message={e.error_message} />
                    <time className="text-xs text-muted-foreground" dateTime={e.created_at}>
                      {when(e.created_at)}
                    </time>
                  </div>
                  <p className="mt-2 font-mono text-xs [overflow-wrap:anywhere]">{e.error_message}</p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    <span className="font-mono">{e.function_name}</span>
                    {e.model_used && <> · <span className="font-mono">{e.model_used}</span></>}
                    {e.response_time_ms ? <> · {e.response_time_ms.toLocaleString()} ms</> : null}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>
    </div>
  );
}

function SeverityLabel({ message }: { message: string }) {
  const s = SEVERITY[getSeverity(message)];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium">
      <span className={`flex h-6 w-6 items-center justify-center rounded ${s.tint}`}>
        <s.icon className={`h-3.5 w-3.5 ${s.text}`} aria-hidden />
      </span>
      {s.label}
    </span>
  );
}

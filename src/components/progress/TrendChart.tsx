// One measure over time: one series, one axis, a hover tooltip (#128).
// Colour only says which chart this is; values and labels use the text inks.
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Point } from "@guru/shared/logic/progress";

export interface TrendChartProps {
  title: string;
  /** A line under the title in words, such as "Average: Good". */
  summary?: string;
  points: Point[];
  kind: "line" | "bar";
  /** The CSS variable holding the series colour, such as "--chart-4". */
  colorVar: string;
  /** How a value reads in the tooltip and the summary. */
  format: (value: number) => string;
  /** How a bucket's date reads on the axis. */
  labelOf: (point: Point) => string;
  /** How it reads in the tooltip, such as "Week of 3 Mar"; the axis label otherwise. */
  tipOf?: (point: Point) => string;
  /** The value axis; from 0 unless set, such as ["dataMin - 5", "dataMax + 5"] for heart rate. */
  domain?: [number | string, number | string];
  ticks?: number[];
  tickFormat?: (value: number) => string;
  emptyText: string;
}

const ink = (name: string) => `hsl(var(${name}))`;

function TipBox({ active, payload, format }: { active?: boolean; payload?: { payload: { tip: string; value: number | null } }[]; format: (v: number) => string }) {
  const row = payload?.[0]?.payload;
  if (!active || !row || row.value === null) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-raised">
      <p className="text-muted-foreground">{row.tip}</p>
      <p className="mt-0.5 font-semibold tabular-nums">{format(row.value)}</p>
    </div>
  );
}

export function TrendChart({ title, summary, points, kind, colorVar, format, labelOf, tipOf, domain, ticks, tickFormat, emptyText }: TrendChartProps) {
  const data = points.map((p) => ({ label: labelOf(p), tip: (tipOf ?? labelOf)(p), value: p.value === null ? null : Math.round(p.value * 10) / 10 }));
  const hasData = data.some((d) => d.value !== null);
  const color = ink(colorVar);
  const axis = { fill: ink("--muted-foreground"), fontSize: 12 };

  // A plain array, not a fragment: Recharts 2 only finds axes that are direct children.
  const common = [
    <CartesianGrid key="grid" vertical={false} stroke={ink("--border")} />,
    <XAxis key="x" dataKey="label" tickLine={false} axisLine={false} tick={axis} minTickGap={24} interval="preserveStartEnd" />,
    <YAxis
      key="y"
      domain={domain ?? [0, "auto"]}
      ticks={ticks}
      tickFormatter={tickFormat}
      allowDecimals={false}
      tickLine={false}
      axisLine={false}
      tick={axis}
      width={36}
    />,
    <Tooltip
      key="tip"
      content={<TipBox format={format} />}
      cursor={kind === "bar" ? { fill: ink("--muted"), opacity: 0.6 } : { stroke: ink("--muted-foreground"), strokeDasharray: "3 3" }}
    />,
  ];

  return (
    <figure className="min-w-0 space-y-2">
      <figcaption>
        <span className="flex items-center gap-2 text-sm font-medium">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />
          {title}
        </span>
        {summary && <span className="mt-0.5 block text-xs text-muted-foreground">{summary}</span>}
      </figcaption>
      {hasData ? (
        <div className="h-44" role="img" aria-label={summary ? `${title}. ${summary}` : title}>
          <ResponsiveContainer width="100%" height="100%">
            {kind === "bar" ? (
              <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -8 }} barCategoryGap={2}>
                {common}
                <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              </BarChart>
            ) : (
              <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
                {common}
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke={color}
                  strokeWidth={2}
                  dot={{ r: 4, fill: color, stroke: ink("--card"), strokeWidth: 2 }}
                  activeDot={{ r: 5, stroke: ink("--card"), strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="flex h-44 items-center justify-center rounded-lg border border-dashed text-center text-sm text-muted-foreground">
          {emptyText}
        </div>
      )}
    </figure>
  );
}

/** The table view of one or more charts: the same buckets, only where something was logged. */
export function TrendTable({ caption, rows, headers }: { caption: string; headers: string[]; rows: { key: string; cells: string[] }[] }) {
  return (
    <div className="max-h-72 overflow-auto rounded-lg border">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col" className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr key={r.key}>
              {r.cells.map((c, i) =>
                i === 0 ? (
                  <th key={i} scope="row" className="px-3 py-2 text-left font-normal">
                    {c}
                  </th>
                ) : (
                  <td key={i} className="px-3 py-2 tabular-nums">
                    {c}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

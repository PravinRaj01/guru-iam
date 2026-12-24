// One measure over time, the web's TrendChart (#128): one series, one axis,
// gaps where nothing was logged, and a tap to read a point. Colour only says
// which chart this is; values and labels use the text inks. Drawn with
// react-native-svg so it stays within the dataviz rules without a chart kit.
import { useState } from "react";
import { Pressable, StyleSheet, View, type GestureResponderEvent } from "react-native";
import Svg, { Circle, Line, Path, Text as SvgText } from "react-native-svg";

import type { Point } from "@guru/shared/logic/progress";

import { AppText } from "@/components/app-text";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing } from "@/theme";

export interface TrendChartProps {
  title: string;
  /** A line under the title in words, such as "Average: Good". */
  summary?: string;
  points: Point[];
  kind: "line" | "bar";
  color: string;
  /** How a value reads when tapped and in the summary. */
  format: (value: number) => string;
  /** How a bucket's date reads on the axis. */
  labelOf: (point: Point) => string;
  /** How it reads when tapped, such as "Week of 3 Mar"; the axis label otherwise. */
  tipOf?: (point: Point) => string;
  /** The value axis: fixed ends, or "padded" to sit 5 either side of the data (heart rate). From 0 otherwise. */
  domain?: [number, number] | "padded";
  ticks?: number[];
  tickFormat?: (value: number) => string;
  emptyText: string;
}

const HEIGHT = 176;
const PAD = { top: 10, right: 8, bottom: 22, left: 36 };

/** A round number at or above the largest value, so the top tick reads well. */
export function niceMax(max: number): number {
  if (max <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= max) return m * step;
  return 10 * step;
}

/** The value axis's ends and ticks for these values. */
export function axisFor(values: number[], domain: TrendChartProps["domain"], ticks?: number[]) {
  let min = 0;
  let max: number;
  if (domain === "padded") {
    min = Math.floor(Math.min(...values) - 5);
    max = Math.ceil(Math.max(...values) + 5);
  } else if (domain) {
    [min, max] = domain;
  } else {
    max = niceMax(Math.max(...values));
  }
  return { min, max, ticks: ticks ?? [min, Math.round((min + max) / 2), max] };
}

/** A bar with rounded top corners, anchored flat on the baseline. */
const barPath = (x: number, y: number, w: number, h: number) => {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};

export function TrendChart({
  title,
  summary,
  points,
  kind,
  color,
  format,
  labelOf,
  tipOf,
  domain,
  ticks,
  tickFormat,
  emptyText,
}: TrendChartProps) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);

  const values = points.map((p) => p.value).filter((v): v is number => v !== null);
  const header = (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <View style={[styles.swatch, { backgroundColor: color }]} />
        <AppText weight="600">{title}</AppText>
      </View>
      {summary ? (
        <AppText variant="caption" tone="muted">
          {summary}
        </AppText>
      ) : null}
    </View>
  );

  if (values.length === 0) {
    return (
      <View style={styles.figure}>
        {header}
        <View style={[styles.empty, { borderColor: colors.border }]}>
          <AppText tone="muted" style={styles.center}>
            {emptyText}
          </AppText>
        </View>
      </View>
    );
  }

  const axis = axisFor(values, domain, ticks);
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const slot = points.length ? plotW / points.length : 0;
  const xOf = (i: number) => PAD.left + slot * (i + 0.5);
  const yOf = (v: number) => PAD.top + plotH * (1 - (v - axis.min) / (axis.max - axis.min || 1));
  const baseline = yOf(Math.max(axis.min, 0));
  const ink = colors["muted-foreground"];

  // Lines break at gaps: a segment joins two logged neighbours only.
  let line = "";
  points.forEach((p, i) => {
    if (p.value === null) return;
    const joined = i > 0 && points[i - 1].value !== null;
    line += `${joined ? "L" : "M"}${xOf(i)},${yOf(p.value)}`;
  });
  const dots = points.length <= 31;
  const alone = (i: number) =>
    (i === 0 || points[i - 1].value === null) && (i === points.length - 1 || points[i + 1].value === null);

  const labelled = [0, Math.floor((points.length - 1) / 2), points.length - 1].filter((v, i, a) => a.indexOf(v) === i);
  const pick = (event: GestureResponderEvent) => {
    if (!slot) return;
    const at = Math.floor((event.nativeEvent.locationX - PAD.left) / slot);
    // The nearest logged point, so a tap in a gap still reads something.
    let best: number | null = null;
    points.forEach((p, i) => {
      if (p.value !== null && (best === null || Math.abs(i - at) < Math.abs(best - at))) best = i;
    });
    setPicked(best);
  };
  const shown = picked !== null && points[picked]?.value != null ? points[picked] : null;

  return (
    <View style={styles.figure}>
      {header}
      <Pressable
        accessible
        accessibilityRole="image"
        accessibilityLabel={summary ? `${title}. ${summary}` : title}
        onPress={pick}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={styles.plot}
      >
        {width > 0 ? (
          <Svg width={width} height={HEIGHT}>
            {axis.ticks.map((tick) => (
              <Line
                key={`g${tick}`}
                x1={PAD.left}
                x2={width - PAD.right}
                y1={yOf(tick)}
                y2={yOf(tick)}
                stroke={colors.border}
                strokeWidth={1}
              />
            ))}
            {axis.ticks.map((tick) => (
              <SvgText key={`t${tick}`} x={PAD.left - 6} y={yOf(tick) + 4} fontSize={11} fill={ink} textAnchor="end">
                {tickFormat ? tickFormat(tick) : String(tick)}
              </SvgText>
            ))}
            {labelled.map((i, n) => (
              <SvgText
                key={`x${i}`}
                x={n === 0 ? PAD.left : n === labelled.length - 1 ? width - PAD.right : xOf(i)}
                y={HEIGHT - 6}
                fontSize={11}
                fill={ink}
                textAnchor={n === 0 ? "start" : n === labelled.length - 1 ? "end" : "middle"}
              >
                {labelOf(points[i])}
              </SvgText>
            ))}
            {shown ? (
              <Line
                x1={xOf(picked!)}
                x2={xOf(picked!)}
                y1={PAD.top}
                y2={baseline}
                stroke={ink}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            ) : null}
            {kind === "bar"
              ? points.map((p, i) => {
                  if (p.value === null) return null;
                  const w = Math.max(2, Math.min(28, slot - 2));
                  const y = yOf(p.value);
                  return (
                    <Path
                      key={p.key}
                      d={barPath(xOf(i) - w / 2, y, w, Math.max(0, baseline - y))}
                      fill={color}
                      opacity={shown && picked !== i ? 0.55 : 1}
                    />
                  );
                })
              : [
                  <Path key="line" d={line} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" />,
                  ...points.map((p, i) =>
                    p.value !== null && (dots || alone(i) || picked === i) ? (
                      <Circle
                        key={p.key}
                        cx={xOf(i)}
                        cy={yOf(p.value)}
                        r={picked === i ? 5 : 4}
                        fill={color}
                        stroke={colors.card}
                        strokeWidth={2}
                      />
                    ) : null,
                  ),
                ]}
          </Svg>
        ) : null}
      </Pressable>
      {/* The tapped point in words; the space is kept so the page doesn't jump. */}
      <AppText variant="caption" tone="muted" style={styles.readout} accessibilityLiveRegion="polite">
        {shown ? `${(tipOf ?? labelOf)(shown)}: ${format(shown.value!)}` : " "}
      </AppText>
    </View>
  );
}

/** The table view of one or more charts: the same buckets, only where something was logged. */
export function TrendTable({ headers, rows }: { headers: string[]; rows: { key: string; cells: string[] }[] }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.table, { borderColor: colors.border }]}>
      <View style={[styles.row, { backgroundColor: colors.muted }]}>
        {headers.map((h, i) => (
          <AppText key={h} variant="caption" tone="muted" weight="600" style={i === 0 ? styles.first : styles.cell}>
            {h}
          </AppText>
        ))}
      </View>
      {rows.map((r) => (
        <View key={r.key} style={[styles.row, { borderTopColor: colors.border }, styles.divider]}>
          {r.cells.map((c, i) => (
            <AppText key={i} variant="caption" style={i === 0 ? styles.first : styles.cell}>
              {c}
            </AppText>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  figure: { gap: spacing.sm },
  header: { gap: 2 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  swatch: { width: 10, height: 10, borderRadius: 5 },
  plot: { height: HEIGHT },
  readout: { minHeight: 18 },
  empty: {
    height: HEIGHT,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  center: { textAlign: "center" },
  table: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, overflow: "hidden" },
  row: { flexDirection: "row", paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: spacing.sm },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  first: { flex: 1.4 },
  cell: { flex: 1, fontVariant: ["tabular-nums"] },
});

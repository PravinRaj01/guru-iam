// A thin bar for "how far along", read out with its label and value.
import { StyleSheet, View, type ColorValue } from "react-native";

import { useTheme } from "@/providers/theme-provider";

export function ProgressBar({
  value,
  max,
  label,
  color,
}: {
  value: number;
  max: number;
  /** Read out, for example "23 days to go". */
  label: string;
  color?: ColorValue;
}) {
  const { colors } = useTheme();
  const share = max > 0 ? Math.min(Math.max(value / max, 0), 1) : 0;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max, now: Math.min(Math.max(value, 0), max) }}
      style={[styles.track, { backgroundColor: colors.muted }]}
    >
      <View style={[styles.fill, { width: `${share * 100}%`, backgroundColor: color ?? colors.primary }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 10, borderRadius: 5, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 5 },
});

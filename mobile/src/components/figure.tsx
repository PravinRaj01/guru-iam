// A small figure card from the web's MetricCard: an icon in its colour, a
// label, then the figure (or a spinner while it loads). Today and Progress use it.
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { AppText } from "@/components/app-text";
import { LoadingState } from "@/components/states";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing, type Palette } from "@/theme";

export function Figure({
  icon,
  tone,
  label,
  loading,
  children,
}: {
  icon: SymbolViewProps["name"];
  tone: keyof Palette;
  label: string;
  loading: boolean;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.figure, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.labelRow}>
        <View style={[styles.icon, { backgroundColor: `${colors[tone]}26` }]}>
          <SymbolView name={icon} size={18} tintColor={colors[tone]} />
        </View>
        <AppText variant="caption" tone="muted" weight="600" style={styles.flex} numberOfLines={2}>
          {label}
        </AppText>
      </View>
      {loading ? <LoadingState compact /> : children}
    </View>
  );
}

const styles = StyleSheet.create({
  figure: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  labelRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  icon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1 },
});

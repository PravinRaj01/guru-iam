// The web's card: a bordered region on the card surface (the "common region"
// of the UX rules). An optional heading and one-line hint sit at its top.
import type { ReactNode } from "react";
import { StyleSheet, View, type ViewProps } from "react-native";

import { AppText } from "@/components/app-text";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing } from "@/theme";

export function Card({
  title,
  hint,
  children,
  style,
  ...props
}: ViewProps & { title?: string; hint?: string; children?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View {...props} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }, style]}>
      {title ? (
        <AppText variant="heading" weight="600" accessibilityRole="header">
          {title}
        </AppText>
      ) : null}
      {hint ? (
        <AppText variant="body" tone="muted" style={styles.hint}>
          {hint}
        </AppText>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  hint: { marginBottom: spacing.xs },
});

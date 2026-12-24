// The web's Button: primary (filled), destructive (filled red, for deleting),
// outline and ghost, at least 44 pt tall.
// While loading it shows a spinner, is read out as busy and ignores presses.
// An optional icon sits before the label (the Google mark, for example).
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, type StyleProp, type ViewStyle } from "react-native";

import { AppText } from "@/components/app-text";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

type Variant = "primary" | "destructive" | "outline" | "ghost";

export function Button({
  label,
  onPress,
  variant = "primary",
  loading = false,
  disabled = false,
  accessibilityHint,
  icon,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: Variant;
  loading?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const inactive = disabled || loading;
  const text =
    variant === "primary"
      ? colors["primary-foreground"]
      : variant === "destructive"
        ? colors["destructive-foreground"]
        : variant === "outline"
          ? colors.foreground
          : colors.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === "primary" && { backgroundColor: colors.primary },
        variant === "destructive" && { backgroundColor: colors.destructive },
        variant === "outline" && { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
        pressed && { opacity: 0.85 },
        disabled && !loading && { opacity: 0.5 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={text} /> : icon}
      <AppText weight="600" style={{ color: text }}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: MIN_TOUCH + 4,
    borderRadius: radius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
});

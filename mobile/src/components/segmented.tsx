// The web's segmented control: one row, the chosen item filled. As page tabs
// it reads out as tabs; as a filter (a range, say) as a group of choices.
import { Pressable, StyleSheet, View } from "react-native";

import { AppText } from "@/components/app-text";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

export interface SegmentedProps<T extends string> {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Read out for the whole row, such as "Recovery pages". */
  label: string;
  /** Pages of one screen (the default), or one choice that filters what's below. */
  kind?: "tabs" | "choice";
}

export function Segmented<T extends string>({ options, value, onChange, label, kind = "tabs" }: SegmentedProps<T>) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole={kind === "tabs" ? "tablist" : "radiogroup"}
      accessibilityLabel={label}
      style={[styles.bar, { backgroundColor: colors.muted }]}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole={kind === "tabs" ? "tab" : "radio"}
            accessibilityState={kind === "tabs" ? { selected } : { checked: selected }}
            onPress={() => onChange(option.value)}
            style={[styles.item, selected && { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <AppText weight={selected ? "600" : "500"} tone={selected ? "default" : "muted"} style={styles.label}>
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", borderRadius: radius.lg, padding: spacing.xs, gap: spacing.xs },
  item: {
    flex: 1,
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
    paddingHorizontal: spacing.xs,
  },
  label: { textAlign: "center" },
});

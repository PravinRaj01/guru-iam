// A short list of options where exactly one is chosen (theme, language):
// full-width rows at least 44 pt tall, read out as a radio group.
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText } from "@/components/app-text";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

export interface Choice<T extends string> {
  value: T;
  label: string;
}

export function ChoiceList<T extends string>({
  label,
  choices,
  value,
  onChange,
}: {
  /** Read out for the group. */
  label: string;
  choices: Choice<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.list}>
      {choices.map((choice) => {
        const selected = choice.value === value;
        return (
          <Pressable
            key={choice.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={choice.label}
            onPress={() => onChange(choice.value)}
            style={({ pressed }) => [
              styles.row,
              {
                backgroundColor: selected ? colors.accent : pressed ? colors.muted : "transparent",
                borderColor: selected ? colors.primary : colors.border,
              },
            ]}
          >
            <AppText weight={selected ? "600" : "400"} style={styles.label}>
              {choice.label}
            </AppText>
            {selected ? (
              <SymbolView name={{ ios: "checkmark", android: "check", web: "check" }} size={20} tintColor={colors.primary} />
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  row: {
    minHeight: MIN_TOUCH + 4,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  label: { flex: 1 },
});

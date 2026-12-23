// The five moods as full-width rows, read out as a radio group. Each shows its
// emoji, its name and its colour, so colour is never the only cue.
import { StyleSheet, View, Pressable } from "react-native";

import { MOODS, type MoodInfo } from "@guru/shared/logic/mood";

import { AppText } from "@/components/app-text";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing, type Palette } from "@/theme";

const MOOD_COLOR: Record<MoodInfo["value"], keyof Palette> = {
  Great: "mood-great",
  Good: "mood-good",
  Okay: "mood-okay",
  Struggling: "mood-struggling",
  Difficult: "mood-difficult",
};

export function MoodChoices({ value, onChange }: { value: string | null; onChange: (mood: MoodInfo["value"]) => void }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t("checkIn.howFeeling")} style={styles.list}>
      {MOODS.map((mood) => {
        const selected = mood.value === value;
        return (
          <Pressable
            key={mood.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={t(mood.labelKey)}
            onPress={() => onChange(mood.value)}
            style={({ pressed }) => [
              styles.row,
              {
                backgroundColor: selected ? colors.accent : pressed ? colors.muted : colors.card,
                borderColor: selected ? colors.brand : colors.border,
                borderWidth: selected ? 2 : 1,
              },
            ]}
          >
            <AppText style={styles.emoji}>{mood.emoji}</AppText>
            <AppText weight={selected ? "600" : "500"} style={styles.label}>
              {t(mood.labelKey)}
            </AppText>
            <View style={[styles.dot, { backgroundColor: colors[MOOD_COLOR[mood.value]] }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  row: {
    minHeight: MIN_TOUCH + 8,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
  },
  emoji: { fontSize: 26, lineHeight: 34 },
  label: { flex: 1 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});

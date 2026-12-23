// "Step N of M" with the step's name and a bar, for any flow with more than
// one step (the goal-gradient rule), as on the web.
import { StyleSheet, View } from "react-native";

import { fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

export function Stepper({ current, total, label }: { current: number; total: number; label?: string }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const step = Math.min(Math.max(Math.round(current), 1), Math.max(total, 1));
  const stepText = fill(t("blocks.stepOf"), { current: step, total });
  return (
    <View style={styles.stepper}>
      <AppText>
        <AppText weight="600" tone="brand">
          {stepText}
        </AppText>
        {label ? <AppText tone="muted">{`  ${label}`}</AppText> : null}
      </AppText>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={stepText}
        accessibilityValue={{ min: 0, max: total, now: step }}
        style={[styles.track, { backgroundColor: colors.muted }]}
      >
        <View style={[styles.fill, { width: `${(step / total) * 100}%`, backgroundColor: colors.primary }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stepper: { gap: spacing.sm },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 3 },
});

// The Recovery tab's pages as a segmented bar, the web's segmented tabs: one
// row, the chosen page filled, read out as tabs.
import { Pressable, StyleSheet, View } from "react-native";

import type { TranslationKey } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import type { RecoveryTab } from "@/lib/sections";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

const LABELS: Record<RecoveryTab, TranslationKey> = {
  journal: "nav.journal",
  goals: "nav.goals",
  coping: "nav.copingTools",
};

export function RecoveryTabs({ value, onChange }: { value: RecoveryTab; onChange: (tab: RecoveryTab) => void }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={t("mobile.recovery.tabs")}
      style={[styles.bar, { backgroundColor: colors.muted }]}
    >
      {(Object.keys(LABELS) as RecoveryTab[]).map((tab) => {
        const selected = tab === value;
        return (
          <Pressable
            key={tab}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(tab)}
            style={[styles.tab, selected && { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <AppText weight={selected ? "600" : "500"} tone={selected ? "default" : "muted"} style={styles.label}>
              {t(LABELS[tab])}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", borderRadius: radius.lg, padding: spacing.xs, gap: spacing.xs },
  tab: {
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

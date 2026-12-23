// The small "Done today" mark beside a finished exercise.
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";

import { AppText } from "@/components/app-text";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing } from "@/theme";

export function DoneToday() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  return (
    <View style={[styles.mark, { backgroundColor: `${colors.success}26` }]}>
      <SymbolView name={{ ios: "checkmark", android: "check", web: "check" }} size={14} tintColor={colors.success} />
      <AppText variant="caption" weight="600" style={{ color: colors.success }}>
        {t("coping.doneToday")}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  mark: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.md,
  },
});

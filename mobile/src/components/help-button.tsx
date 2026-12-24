// "Get help now": the red Help pill that opens the crisis lines sheet
// (src/app/crisis-help.tsx). The same one on Today and in the coach, so it's
// one tap away wherever someone is when they need it.
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet } from "react-native";

import { AppText } from "@/components/app-text";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

export function HelpButton() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("crisis.open")}
      onPress={() => router.push("/crisis-help")}
      hitSlop={spacing.xs}
      style={({ pressed }) => [
        styles.help,
        {
          borderColor: colors.destructive,
          backgroundColor: pressed ? `${colors.destructive}26` : `${colors.destructive}14`,
        },
      ]}
    >
      <SymbolView
        name={{ ios: "lifepreserver", android: "support", web: "support" }}
        size={18}
        tintColor={colors.destructive}
      />
      <AppText weight="600" style={{ color: colors.destructive }}>
        {t("crisis.short")}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  help: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: MIN_TOUCH - 4,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.lg,
  },
});

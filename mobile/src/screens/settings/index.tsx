// Settings (#130, M9): the web's seven sections as a list, each opening its
// own screen, as the web does on a phone.
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { AppText } from "@/components/app-text";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

import { SETTINGS_SECTIONS } from "./sections";

export function Settings() {
  const { t } = useLanguage();
  const { colors } = useTheme();

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      <AppText tone="muted">{t("settings.subtitle")}</AppText>
      <View
        accessibilityLabel={t("settings.sections")}
        style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        {SETTINGS_SECTIONS.map(({ id, icon, label, hint }, index) => (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityLabel={t(label)}
            accessibilityHint={t(hint)}
            onPress={() => router.push({ pathname: "/settings/[section]", params: { section: id } })}
            style={({ pressed }) => [
              styles.row,
              index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
              pressed && { backgroundColor: colors.muted },
            ]}
          >
            <SymbolView name={icon} size={22} tintColor={colors.primary} />
            <View style={styles.flex}>
              <AppText weight="600">{t(label)}</AppText>
              <AppText variant="caption" tone="muted">
                {t(hint)}
              </AppText>
            </View>
            <SymbolView
              name={{ ios: "chevron.right", android: "chevron_right", web: "chevron_right" }}
              size={18}
              tintColor={colors["muted-foreground"]}
            />
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  list: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, overflow: "hidden" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: MIN_TOUCH + spacing.md,
  },
  flex: { flex: 1 },
});

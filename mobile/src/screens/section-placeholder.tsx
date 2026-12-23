// What each tab shows until its part is built (M3–M7): the section's name,
// the pages coming to it, each opening on the website meanwhile (or in the
// app, once a page is built there).
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { AppText } from "@/components/app-text";
import { Card } from "@/components/card";
import { section, type SectionId } from "@/lib/sections";
import { openOnWeb } from "@/lib/web";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

export function SectionPlaceholder({ id }: { id: SectionId }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const { labelKey, pages } = section(id);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AppHeader />
      <ScrollView contentContainerStyle={styles.content}>
        <AppText variant="title" weight="700" accessibilityRole="header">
          {t(labelKey)}
        </AppText>
        <Card title={t("mobile.placeholder.title")} hint={t("mobile.placeholder.hint")}>
          <View style={styles.pages}>
            {pages.map((page) => (
              <Pressable
                key={page.webPath}
                accessibilityRole={page.route ? "button" : "link"}
                accessibilityLabel={t(page.labelKey)}
                accessibilityHint={page.route ? undefined : t("mobile.opensWebsite")}
                onPress={() => (page.route ? router.push(page.route) : void openOnWeb(page.webPath))}
                style={({ pressed }) => [
                  styles.page,
                  { borderColor: colors.border, backgroundColor: pressed ? colors.muted : "transparent" },
                ]}
              >
                <View style={[styles.dot, { backgroundColor: colors.brand }]} />
                <AppText style={styles.pageLabel}>{t(page.labelKey)}</AppText>
                <SymbolView
                  name={
                    page.route
                      ? { ios: "chevron.right", android: "chevron_right", web: "chevron_right" }
                      : { ios: "arrow.up.right.square", android: "open_in_new", web: "open_in_new" }
                  }
                  size={18}
                  tintColor={colors["muted-foreground"]}
                />
              </Pressable>
            ))}
          </View>
          <Pressable
            accessibilityRole="link"
            onPress={() => void openOnWeb((pages.find((p) => !p.route) ?? pages[0]).webPath)}
            style={({ pressed }) => [styles.button, { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
          >
            <AppText weight="600" style={{ color: colors["primary-foreground"] }}>
              {t("mobile.placeholder.openWeb")}
            </AppText>
          </Pressable>
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg },
  pages: { gap: spacing.sm, marginVertical: spacing.xs },
  page: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  pageLabel: { flex: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  button: {
    minHeight: MIN_TOUCH,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    marginTop: spacing.sm,
  },
});

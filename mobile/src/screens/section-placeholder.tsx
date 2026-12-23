// What each tab shows until its part is built (M3–M7): the section's name,
// the pages coming to it, each opening on the website meanwhile.
import { SymbolView } from "expo-symbols";
import * as WebBrowser from "expo-web-browser";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { AppText } from "@/components/app-text";
import { Card } from "@/components/card";
import { WEB_URL } from "@/lib/api";
import { section, type SectionId } from "@/lib/sections";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

export function SectionPlaceholder({ id }: { id: SectionId }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const { labelKey, pages } = section(id);
  const openOnWeb = (path: string) => WebBrowser.openBrowserAsync(new URL(path, WEB_URL).toString());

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
                accessibilityRole="link"
                accessibilityLabel={t(page.labelKey)}
                onPress={() => openOnWeb(page.webPath)}
                style={({ pressed }) => [
                  styles.page,
                  { borderColor: colors.border, backgroundColor: pressed ? colors.muted : "transparent" },
                ]}
              >
                <View style={[styles.dot, { backgroundColor: colors.brand }]} />
                <AppText style={styles.pageLabel}>{t(page.labelKey)}</AppText>
                <SymbolView
                  name={{ ios: "arrow.up.right.square", android: "open_in_new", web: "open_in_new" }}
                  size={18}
                  tintColor={colors["muted-foreground"]}
                />
              </Pressable>
            ))}
          </View>
          <Pressable
            accessibilityRole="link"
            onPress={() => openOnWeb(pages[0].webPath)}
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

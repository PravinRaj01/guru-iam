// The Progress tab (MOBILE_PLAN.md §7): Progress and Achievements as two pages,
// picked with ?tab= (so the website's /progress and /achievements links, and
// the weekly report and milestone pushes, open the right one). Pull down to
// refresh. Health (Health Connect) joins them in M10.
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import type { TranslationKey } from "@guru/shared/i18n";

import { AppHeader } from "@/components/app-header";
import { AppText } from "@/components/app-text";
import { Segmented } from "@/components/segmented";
import { PROGRESS_TABS, type ProgressTab } from "@/lib/sections";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

import { Achievements } from "./achievements";
import { Overview } from "./overview";

const LABELS: Record<ProgressTab, TranslationKey> = { progress: "nav.progress", achievements: "nav.achievements" };

const asTab = (value: unknown): ProgressTab =>
  PROGRESS_TABS.includes(value as ProgressTab) ? (value as ProgressTab) : "progress";

export function Progress() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ tab?: string }>();
  // The page asked for by the link, unless the member has picked one since.
  const [choice, setChoice] = useState<{ param?: string; tab: ProgressTab } | null>(null);
  const tab = choice && choice.param === params.tab ? choice.tab : asTab(params.tab);
  const [refreshing, setRefreshing] = useState(false);

  const choose = (next: ProgressTab) => {
    setChoice({ param: params.tab, tab: next });
    router.setParams({ tab: next });
  };

  const refresh = async () => {
    setRefreshing(true);
    await queryClient.refetchQueries({ type: "active" });
    setRefreshing(false);
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AppHeader />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />
        }
      >
        <View style={styles.heading}>
          <AppText variant="title" weight="700" accessibilityRole="header">
            {t(tab === "progress" ? "progress.title" : "achievements.title")}
          </AppText>
          <AppText tone="muted">{t(tab === "progress" ? "hint.progress" : "hint.achievements")}</AppText>
        </View>
        <Segmented
          label={t("mobile.progress.tabs")}
          options={PROGRESS_TABS.map((value) => ({ value, label: t(LABELS[value]) }))}
          value={tab}
          onChange={choose}
        />
        {tab === "progress" ? <Overview /> : <Achievements />}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  heading: { gap: spacing.xs },
});

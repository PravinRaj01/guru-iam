// The Recovery tab (MOBILE_PLAN.md §7): the way into the check-in, then the
// journal, goals and coping tools as three pages, picked with ?tab= (so the
// website's /journal, /goals and /coping links open the right one). Pull down
// to refresh. Without signal each page shows what was saved on the phone.
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { AppText } from "@/components/app-text";
import { RECOVERY_TABS, type RecoveryTab } from "@/lib/sections";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

import { CheckInRow } from "./check-in-row";
import { Coping } from "./coping";
import { Goals } from "./goals";
import { Journal } from "./journal";
import { RecoveryTabs } from "./tabs";

const asTab = (value: unknown): RecoveryTab =>
  RECOVERY_TABS.includes(value as RecoveryTab) ? (value as RecoveryTab) : "journal";

export function Recovery() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ tab?: string }>();
  // The page asked for by the link, unless the member has picked one since.
  const [choice, setChoice] = useState<{ param?: string; tab: RecoveryTab } | null>(null);
  const tab = choice && choice.param === params.tab ? choice.tab : asTab(params.tab);
  const [refreshing, setRefreshing] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const pagesTop = useRef(0);

  const choose = (next: RecoveryTab) => {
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
      <KeyboardAvoidingView behavior="padding" style={styles.screen}>
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />
          }
        >
          <AppText variant="title" weight="700" accessibilityRole="header">
            {t("nav.recovery")}
          </AppText>
          <CheckInRow />
          <View
            style={styles.pages}
            onLayout={(event) => {
              pagesTop.current = event.nativeEvent.layout.y;
            }}
          >
            <RecoveryTabs value={tab} onChange={choose} />
            {tab === "journal" ? (
              <Journal onEdit={() => scroll.current?.scrollTo({ y: pagesTop.current, animated: true })} />
            ) : null}
            {tab === "goals" ? <Goals /> : null}
            {tab === "coping" ? <Coping /> : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  pages: { gap: spacing.lg },
});

// Today (MOBILE_PLAN.md §7, the web's Dashboard): a greeting with "Get help
// now" beside it (#269), the days-sober hero, today's plan, a one-time offer
// to turn on notifications, and the streak and last mood. Pull down to refresh.
// Without signal it shows what was saved on the phone and says so.
import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { fill } from "@guru/shared/i18n";

import { AppHeader } from "@/components/app-header";
import { AppText } from "@/components/app-text";
import { HelpButton } from "@/components/help-button";
import { ErrorState, LoadingState, OfflineNote } from "@/components/states";
import { recoveryTab } from "@/lib/sections";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

import { Figures } from "./figures";
import { Hero } from "./hero";
import { Plan, type PlanStep } from "./plan";
import { PushCard } from "./push-card";
import { useToday } from "./use-today";

export function Today() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const data = useToday();
  const [refreshing, setRefreshing] = useState(false);
  const profile = data.profile.data;

  const refresh = async () => {
    setRefreshing(true);
    await data.refetchAll();
    setRefreshing(false);
  };

  let body;
  if (!profile) {
    // The crisis lines stay one tap away even when the profile can't load.
    body = (
      <>
        <View style={[styles.top, styles.helpOnly]}>
          <HelpButton />
        </View>
        {data.profile.isError ? (
          <ErrorState onRetry={() => void data.profile.refetch()} retrying={data.profile.isFetching} />
        ) : (
          <LoadingState />
        )}
      </>
    );
  } else {
    const hour = new Date().getHours();
    const greeting = t(
      hour < 12 ? "dashboard.greeting.morning" : hour < 18 ? "dashboard.greeting.afternoon" : "dashboard.greeting.evening",
    );
    const status = data.checkIns.isSuccess
      ? t(data.checkedInToday ? "dashboard.status.checkedIn" : "dashboard.status.notYet")
      : null;

    const steps: PlanStep[] = [
      { id: "check-in", label: t("dashboard.plan.checkIn"), done: data.checkedInToday, open: { route: "/check-in" } },
      !data.goals || data.goals.active === 0
        ? { id: "goal", label: t("dashboard.plan.firstGoal"), done: false, open: { route: recoveryTab("goals") } }
        : data.goals.next
          ? { id: "goal", label: fill(t("dashboard.plan.goal"), { title: data.goals.next.title }), done: false, open: { route: recoveryTab("goals") } }
          : { id: "goal", label: t("dashboard.plan.goalsDone"), done: true, open: { route: recoveryTab("goals") } },
      { id: "coping", label: t("dashboard.plan.coping"), done: data.copedToday, open: { route: recoveryTab("coping") } },
    ];

    body = (
      <>
        <View style={styles.top}>
          <View style={styles.greeting}>
            <AppText variant="title" weight="700" accessibilityRole="header">
              {profile.pseudonym ? `${greeting}, ${profile.pseudonym}` : greeting}
            </AppText>
            <AppText tone="muted">{status ?? t("hint.dashboard")}</AppText>
          </View>
          <HelpButton />
        </View>
        {data.offline ? <OfflineNote /> : null}
        {profile.sobriety_start_date ? <Hero startDate={profile.sobriety_start_date} /> : null}
        <Plan steps={steps} loading={data.planLoading} />
        <PushCard />
        {data.checkIns.isError && !data.checkIns.data ? (
          <ErrorState onRetry={() => void data.checkIns.refetch()} retrying={data.checkIns.isFetching} />
        ) : (
          <Figures
            loading={data.checkIns.isPending}
            streak={data.streakAlive && profile.current_streak ? profile.current_streak : null}
            best={profile.longest_streak ?? 0}
            last7={data.last7}
            mood={data.lastMood}
          />
        )}
      </>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AppHeader />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[colors.primary]} tintColor={colors.primary} />
        }
      >
        {body}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  // The greeting, with "Get help now" on its right.
  top: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  helpOnly: { justifyContent: "flex-end" },
  greeting: { flex: 1, gap: spacing.xs },
});

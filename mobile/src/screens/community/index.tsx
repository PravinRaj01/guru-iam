// The Community tab (the web's Community, #129): share a milestone from the
// top, this week's numbers, then the feed in four tabs, each with an empty
// state that says what fills it. The feed refreshes every 15 s while the tab
// is open; pull down to refresh now.
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { dateLocales, fill, type TranslationKey } from "@guru/shared/i18n";

import { AppHeader } from "@/components/app-header";
import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Segmented } from "@/components/segmented";
import { ErrorState, LoadingState, OfflineNote } from "@/components/states";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing, type Palette } from "@/theme";

import { PostCard } from "./post-card";
import {
  FEED_KEY,
  FEEDS,
  STATS_KEY,
  useFeed,
  useHeartbeat,
  useStats,
  type Feed,
  type PopularBy,
} from "./use-community";

const LABELS: Record<Feed, TranslationKey> = {
  latest: "community.latest",
  "most-supported": "community.popular",
  week: "community.week",
  "my-posts": "community.mine",
};

/** Each feed's empty state: what's missing and what fills it. */
const EMPTY: Record<Feed, { title: TranslationKey; description: TranslationKey }> = {
  latest: { title: "community.noMilestones", description: "community.beFirst" },
  "most-supported": { title: "community.noPopular", description: "community.startSupporting" },
  week: { title: "community.noMilestonesWeek", description: "community.beFirstWeek" },
  "my-posts": { title: "community.noShared", description: "community.shareProgress" },
};

type Sym = SymbolViewProps["name"];
const sym = (ios: string, android: string): Sym => ({ ios, android, web: android }) as Sym;

export function Community() {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [feed, setFeed] = useState<Feed>("latest");
  const [popularBy, setPopularBy] = useState<PopularBy>("likes");
  const [refreshing, setRefreshing] = useState(false);
  const posts = useFeed(feed, popularBy);
  const stats = useStats();
  useHeartbeat();
  const numberFormat = new Intl.NumberFormat(dateLocales[language]);

  const share = () => router.push("/share-milestone");
  const refreshFeed = () => {
    void queryClient.invalidateQueries({ queryKey: FEED_KEY });
    void queryClient.invalidateQueries({ queryKey: STATS_KEY });
  };
  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([posts.refetch(), stats.refetch()]);
    setRefreshing(false);
  };

  const figures: { icon: Sym; tone: keyof Palette; value?: number; label: TranslationKey }[] = [
    {
      icon: sym("person.3.fill", "group"),
      tone: "brand",
      value: stats.data?.total_members,
      label: "community.stat.members",
    },
    {
      icon: sym("rosette", "workspace_premium"),
      tone: "warning-strong",
      value: stats.data?.milestones_this_week,
      label: "community.stat.milestones",
    },
    {
      icon: sym("heart.fill", "favorite"),
      tone: "chart-2",
      value: stats.data?.loves_this_week,
      label: "community.stat.loves",
    },
    {
      icon: sym("bubble.left.fill", "chat_bubble"),
      tone: "chart-3",
      value: stats.data?.comments_this_week,
      label: "community.stat.comments",
    },
  ];
  const empty = EMPTY[feed];
  const emptyAction =
    feed === "most-supported"
      ? { label: t("community.seeLatest"), onPress: () => setFeed("latest") }
      : { label: t(feed === "my-posts" ? "community.shareFirst" : "community.shareCta"), onPress: share };

  let list;
  if (posts.isPending) list = <LoadingState compact />;
  else if (posts.isError && !posts.data)
    list = <ErrorState onRetry={() => void posts.refetch()} retrying={posts.isFetching} />;
  else if (posts.data.length === 0)
    list = (
      <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <AppText weight="600" style={styles.center}>
          {t(empty.title)}
        </AppText>
        <AppText tone="muted" style={styles.center}>
          {t(empty.description)}
        </AppText>
        <Button variant="outline" label={emptyAction.label} onPress={emptyAction.onPress} />
      </View>
    );
  else list = posts.data.map((post) => <PostCard key={post.id} post={post} onChanged={refreshFeed} />);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AppHeader />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />
        }
      >
        <View style={styles.titleRow}>
          <View style={styles.flex}>
            <AppText variant="title" weight="700" accessibilityRole="header">
              {t("community.title")}
            </AppText>
            <AppText tone="muted">{t("hint.community")}</AppText>
          </View>
          <Button
            label={t("community.shareShort")}
            accessibilityHint={t("community.shareCta")}
            icon={<SymbolView name={sym("plus", "add")} size={18} tintColor={colors["primary-foreground"]} />}
            onPress={share}
          />
        </View>

        <View
          accessibilityLabel={t("community.statsLabel")}
          style={[styles.stats, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <View style={styles.figures}>
            {figures.map(({ icon, tone, value, label }) => (
              <View key={label} style={styles.figure} accessible accessibilityLabel={`${t(label)}: ${value ?? "–"}`}>
                <SymbolView name={icon} size={18} tintColor={colors[tone]} />
                <View style={styles.flex}>
                  <AppText variant="heading" weight="700" style={styles.nums}>
                    {value === undefined ? "–" : numberFormat.format(value)}
                  </AppText>
                  <AppText variant="caption" tone="muted">
                    {t(label)}
                  </AppText>
                </View>
              </View>
            ))}
          </View>
          {stats.data?.online_members ? (
            <View style={[styles.online, { borderTopColor: colors.border }]}>
              <View style={[styles.dot, { backgroundColor: colors.success }]} />
              <AppText variant="caption" tone="muted">
                {fill(t("community.stat.online"), { count: numberFormat.format(stats.data.online_members) })}
              </AppText>
            </View>
          ) : null}
        </View>

        <Segmented
          label={t("mobile.community.feeds")}
          options={FEEDS.map((value) => ({ value, label: t(LABELS[value]) }))}
          value={feed}
          onChange={setFeed}
        />
        {feed === "most-supported" ? (
          <View style={styles.sort}>
            <AppText variant="caption" tone="muted" weight="600">
              {t("community.sortBy")}
            </AppText>
            <Segmented
              kind="choice"
              label={t("community.sortBy")}
              options={[
                { value: "likes" as const, label: t("community.mostLiked") },
                { value: "comments" as const, label: t("community.mostCommented") },
              ]}
              value={popularBy}
              onChange={setPopularBy}
            />
          </View>
        ) : null}
        {posts.isError && posts.data ? <OfflineNote /> : null}
        <View style={styles.list}>{list}</View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  titleRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  flex: { flex: 1 },
  stats: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  figures: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing.md },
  figure: { width: "50%", flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingRight: spacing.sm },
  nums: { fontVariant: ["tabular-nums"] },
  online: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  sort: { gap: spacing.sm },
  list: { gap: spacing.md },
  empty: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.sm,
    alignItems: "center",
  },
  center: { textAlign: "center" },
});

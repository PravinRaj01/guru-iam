// The Achievements page (the web's Achievements, #128): your level and XP with
// the next achievement to aim for, then the catalogue grouped by what earns it.
// Locked ones say what earns them and how close you are.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useMemo } from "react";
import { StyleSheet, View } from "react-native";

import {
  evaluateAchievements,
  getAchievementProgress,
  listAchievements,
  type Achievement,
} from "@guru/shared/api/goalsService";
import { getMyProfile } from "@guru/shared/api/profileService";
import { dateLocales, fill, type TranslationKey } from "@guru/shared/i18n";
import { levelProgress, nextUp, progressOf, ruleOf } from "@guru/shared/logic/achievements";

import { AppText } from "@/components/app-text";
import { Card } from "@/components/card";
import { ProgressBar } from "@/components/progress-bar";
import { ErrorState, LoadingState } from "@/components/states";
import { PROFILE_KEY } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing, type Palette } from "@/theme";

export const ACHIEVEMENTS_KEY = ["achievements"] as const;
export const ACHIEVEMENT_PROGRESS_KEY = ["achievement-progress"] as const;

type Symbol = SymbolViewProps["name"];
const sym = (ios: string, android: string): Symbol => ({ ios, android, web: android }) as Symbol;

/** The web's lucide icon names, as symbols. */
const ICONS: Record<string, Symbol> = {
  Star: sym("star.fill", "star"),
  Target: sym("target", "track_changes"),
  Award: sym("rosette", "workspace_premium"),
  BookOpen: sym("book.fill", "menu_book"),
  BookMarked: sym("bookmark.fill", "bookmark"),
  Medal: sym("medal.fill", "military_tech"),
  Flame: sym("flame.fill", "local_fire_department"),
  Trophy: sym("trophy.fill", "emoji_events"),
};
const TROPHY = ICONS.Trophy;

/** Group order and colour, from the theme tokens; unknown categories go last in violet. */
const CATEGORIES: { id: string; tone: keyof Palette }[] = [
  { id: "check_in", tone: "brand" },
  { id: "streak", tone: "chart-2" },
  { id: "sobriety", tone: "warning-strong" },
  { id: "journal", tone: "chart-3" },
  { id: "goals", tone: "success" },
];
const toneOf = (category: string): keyof Palette => CATEGORIES.find((c) => c.id === category)?.tone ?? "chart-5";

export function Achievements() {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const dateFormat = new Intl.DateTimeFormat(dateLocales[language], {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: PROFILE_KEY, queryFn: getMyProfile });
  const achievementsQuery = useQuery({
    queryKey: ACHIEVEMENTS_KEY,
    queryFn: async () => {
      // Days sober grows without any write, so award what's due first. New
      // awards add XP, which may be a new level.
      const awarded = await evaluateAchievements().catch(() => []);
      if (awarded.length > 0) void queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
      return listAchievements();
    },
  });
  const { data: totals } = useQuery({ queryKey: ACHIEVEMENT_PROGRESS_KEY, queryFn: getAchievementProgress });

  const achievements = useMemo(() => achievementsQuery.data ?? [], [achievementsQuery.data]);
  const groups = useMemo(() => {
    const known = CATEGORIES.map((c) => c.id);
    const extra = [...new Set(achievements.map((a) => a.category))].filter((c) => !known.includes(c)).sort();
    return [...known, ...extra]
      .map((id) => ({ id, items: achievements.filter((a) => a.category === id) }))
      .filter((g) => g.items.length > 0);
  }, [achievements]);

  const level = profile.data?.level ?? 1;
  const xp = profile.data?.xp ?? 0;
  const { into, step, toNext } = levelProgress(xp, level);
  const earnedCount = achievements.filter((a) => a.earned_at).length;
  const next = nextUp(achievements, totals);

  const ruleText = (a: Achievement) => {
    const rule = ruleOf(a.requirements);
    if (!rule) return a.description;
    if (rule.target === 1) return t(`achievements.rule.${rule.key}.one` as TranslationKey);
    return fill(t(`achievements.rule.${rule.key}` as TranslationKey), { n: rule.target });
  };
  const categoryName = (id: string) =>
    CATEGORIES.some((c) => c.id === id) ? t(`achievements.cat.${id}` as TranslationKey) : t("achievements.cat.other");

  const progressRow = (a: Achievement) => {
    const p = progressOf(a, totals);
    if (!p) return null;
    const text = fill(t("achievements.progressOf"), { current: p.current, target: p.target });
    return (
      <View style={styles.progressRow}>
        <View style={styles.flex}>
          <ProgressBar value={p.current} max={p.target} label={text} color={colors[toneOf(a.category)]} />
        </View>
        <AppText variant="caption" tone="muted" style={styles.nums}>
          {text}
        </AppText>
      </View>
    );
  };

  const icon = (a: Achievement, earned: boolean) => {
    const tone = colors[toneOf(a.category)];
    return (
      <View style={[styles.icon, { backgroundColor: earned ? `${tone}26` : colors.muted }]}>
        <SymbolView name={ICONS[a.icon] ?? TROPHY} size={22} tintColor={earned ? tone : colors["muted-foreground"]} />
        {!earned ? (
          <View style={[styles.lock, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <SymbolView name={sym("lock.fill", "lock")} size={11} tintColor={colors["muted-foreground"]} />
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <View style={styles.page}>
      <Card title={t("achievements.levelTitle")} hint={t("achievements.levelHint")}>
        {profile.isPending ? (
          <LoadingState compact />
        ) : (
          <View style={styles.level}>
            <View style={styles.levelRow}>
              <AppText display style={[styles.levelValue, { color: colors["warning-strong"] }]}>
                {fill(t("achievements.levelValue"), { level })}
              </AppText>
              {achievementsQuery.data ? (
                <AppText variant="caption" tone="muted">
                  {fill(t("achievements.earnedOf"), { earned: earnedCount, total: achievements.length })}
                </AppText>
              ) : null}
            </View>
            <ProgressBar
              value={into}
              max={step}
              label={fill(t("achievements.xpOf"), { current: into, total: step })}
              color={colors.warning}
            />
            <View style={styles.xpRow}>
              <AppText variant="caption" tone="muted" style={styles.nums}>
                {fill(t("achievements.xpOf"), { current: into, total: step })}
              </AppText>
              <AppText variant="caption" tone="muted">
                {fill(t("achievements.xpToNext"), { xp: toNext, level: level + 1 })}
              </AppText>
            </View>
          </View>
        )}
        <View style={[styles.next, { borderColor: `${colors.warning}4d`, backgroundColor: `${colors.warning}1a` }]}>
          <AppText variant="caption" weight="700" style={{ color: colors["warning-strong"] }}>
            {t("achievements.next")}
          </AppText>
          {achievementsQuery.isPending ? (
            <LoadingState compact />
          ) : next ? (
            <View style={styles.item}>
              {icon(next, false)}
              <View style={styles.itemBody}>
                <AppText weight="600">{next.title}</AppText>
                <AppText tone="muted">{ruleText(next)}</AppText>
                {progressRow(next)}
              </View>
            </View>
          ) : (
            <AppText>{t("achievements.allDone")}</AppText>
          )}
        </View>
      </Card>

      <Card title={t("achievements.listTitle")} hint={t("achievements.listHint")}>
        {achievementsQuery.isPending ? (
          <LoadingState compact />
        ) : achievementsQuery.isError && !achievementsQuery.data ? (
          <ErrorState onRetry={() => void achievementsQuery.refetch()} retrying={achievementsQuery.isFetching} />
        ) : (
          <View style={styles.groups}>
            {groups.map((group) => (
              <View key={group.id} style={styles.group}>
                <View style={[styles.groupHead, { borderBottomColor: colors.border }]}>
                  <AppText weight="600" accessibilityRole="header">
                    {categoryName(group.id)}
                  </AppText>
                  <AppText variant="caption" tone="muted">
                    {fill(t("achievements.earnedOf"), {
                      earned: group.items.filter((a) => a.earned_at).length,
                      total: group.items.length,
                    })}
                  </AppText>
                </View>
                {group.items.map((a) => {
                  const earned = !!a.earned_at;
                  const tone = colors[toneOf(a.category)];
                  return (
                    <View
                      key={a.id}
                      style={[
                        styles.item,
                        styles.card,
                        { borderColor: earned ? `${tone}4d` : colors.border },
                        earned && { backgroundColor: `${tone}0f` },
                      ]}
                    >
                      {icon(a, earned)}
                      <View style={styles.itemBody}>
                        <View style={styles.titleRow}>
                          <AppText weight="600" tone={earned ? "default" : "muted"} style={styles.flex}>
                            {a.title}
                          </AppText>
                          <View style={[styles.xp, { backgroundColor: earned ? `${tone}26` : colors.muted }]}>
                            <AppText
                              variant="caption"
                              weight="600"
                              style={{ color: earned ? tone : colors["muted-foreground"] }}
                            >
                              {fill(t("achievements.xpReward"), { xp: a.xp_reward })}
                            </AppText>
                          </View>
                        </View>
                        <AppText tone="muted">{ruleText(a)}</AppText>
                        {earned ? (
                          <AppText variant="caption" weight="600" style={{ color: colors.success }}>
                            {`✓ ${fill(t("achievements.earnedOn"), { date: dateFormat.format(new Date(a.earned_at!)) })}`}
                          </AppText>
                        ) : (
                          <View accessibilityLabel={t("achievements.locked")}>{progressRow(a)}</View>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing.lg },
  flex: { flex: 1 },
  nums: { fontVariant: ["tabular-nums"] },
  level: { gap: spacing.sm },
  levelRow: { flexDirection: "row", alignItems: "flex-end", flexWrap: "wrap", gap: spacing.md },
  levelValue: { fontSize: 44, lineHeight: 52 },
  xpRow: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: spacing.sm },
  next: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm, marginTop: spacing.sm },
  groups: { gap: spacing.xl },
  group: { gap: spacing.sm },
  groupHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: spacing.sm,
  },
  item: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md },
  itemBody: { flex: 1, gap: spacing.xs },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  xp: { borderRadius: 999, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  icon: { width: 44, height: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  lock: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  progressRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingTop: spacing.xs },
});

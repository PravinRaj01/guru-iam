// Achievements (#128): your level and XP with the next achievement to aim for,
// then the catalogue grouped by what earns it. Locked ones say what earns them
// and how close you are.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Award, BookMarked, BookOpen, Check, Flame, Lock, Medal, Star, Target, Trophy, type LucideIcon } from "lucide-react";
import { ErrorState } from "@/components/blocks/ErrorState";
import { CardSkeleton } from "@/components/blocks/PageLoading";
import { ProgressBar } from "@/components/blocks/ProgressBar";
import { Section } from "@/components/blocks/Section";
import LevelUpDialog from "@/components/LevelUpDialog";
import { PageHeader } from "@/components/layout/PageHeader";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useLevelUp } from "@/hooks/useLevelUp";
import { dateLocales, fill, type TranslationKey } from "@guru/shared/i18n";
import { levelProgress, nextUp, progressOf, ruleOf } from "@guru/shared/logic/achievements";
import { cn } from "@/lib/utils";
import { evaluateAchievements, getAchievementProgress, listAchievements, type Achievement } from "@guru/shared/api/goalsService";
import { getMyProfile } from "@guru/shared/api/profileService";

const ICONS: Record<string, LucideIcon> = { Star, Target, Award, BookOpen, BookMarked, Medal, Flame, Trophy };

/** Group order and accent, from the theme tokens; unknown categories go last in violet. */
const CATEGORIES: { id: string; tone: { chip: string; card: string; bar: string } }[] = [
  { id: "check_in", tone: { chip: "bg-accent text-brand", card: "border-brand/30 from-brand/10", bar: "bg-brand" } },
  { id: "streak", tone: { chip: "bg-chart-2/15 text-chart-2", card: "border-chart-2/30 from-chart-2/10", bar: "bg-chart-2" } },
  { id: "sobriety", tone: { chip: "bg-warning/20 text-warning-strong", card: "border-warning/40 from-warning/15", bar: "bg-warning-strong" } },
  { id: "journal", tone: { chip: "bg-chart-3/15 text-chart-3", card: "border-chart-3/30 from-chart-3/10", bar: "bg-chart-3" } },
  { id: "goals", tone: { chip: "bg-success/15 text-success", card: "border-success/30 from-success/10", bar: "bg-success" } },
];
const OTHER = { chip: "bg-chart-5/15 text-chart-5", card: "border-chart-5/30 from-chart-5/10", bar: "bg-chart-5" };
const toneOf = (category: string) => CATEGORIES.find((c) => c.id === category)?.tone ?? OTHER;

const Achievements = () => {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const userId = user?.id;
  const dateFormat = new Intl.DateTimeFormat(dateLocales[language], { day: "numeric", month: "short", year: "numeric" });

  const { data: profile, isLoading: profileLoading } = useQuery({ queryKey: ["profile", userId], queryFn: getMyProfile, enabled: !!userId });
  const achievementsQuery = useQuery({
    queryKey: ["achievements", userId],
    queryFn: async () => {
      // Days sober grows without any write, so award what's due first.
      await evaluateAchievements().catch(() => undefined);
      return listAchievements();
    },
    enabled: !!userId,
  });
  const { data: totals } = useQuery({ queryKey: ["achievement-progress", userId], queryFn: getAchievementProgress, enabled: !!userId });
  const { showLevelUp, oldLevel, newLevel, closeLevelUp } = useLevelUp(profile);

  const achievements = useMemo(() => achievementsQuery.data ?? [], [achievementsQuery.data]);
  const groups = useMemo(() => {
    const known = CATEGORIES.map((c) => c.id);
    const ids = [...known, ...[...new Set(achievements.map((a) => a.category))].filter((c) => !known.includes(c)).sort()];
    return ids.map((id) => ({ id, items: achievements.filter((a) => a.category === id) })).filter((g) => g.items.length > 0);
  }, [achievements]);

  const level = profile?.level ?? 1;
  const xp = profile?.xp ?? 0;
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

  const progressBar = (a: Achievement, className?: string) => {
    const p = progressOf(a, totals);
    if (!p) return null;
    const text = fill(t("achievements.progressOf"), { current: p.current, target: p.target });
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <ProgressBar value={p.current} max={p.target} label={text} className="flex-1" fillClassName={toneOf(a.category).bar} />
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{text}</span>
      </div>
    );
  };

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PageHeader title={t("achievements.title")} subtitle={t("hint.achievements")} />

      <div className="mx-auto w-full max-w-6xl space-y-4 px-4 pb-6 pt-4 sm:space-y-6">
        <Section title={t("achievements.levelTitle")} description={t("achievements.levelHint")}>
          <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
            {profileLoading ? (
              <CardSkeleton lines={2} className="border-0 bg-transparent p-0 shadow-none" />
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
                  <p className="bg-linear-to-b from-warning to-warning-strong bg-clip-text text-5xl font-bold tabular-nums text-transparent sm:text-6xl">
                    {fill(t("achievements.levelValue"), { level })}
                  </p>
                  {!achievementsQuery.isLoading && (
                    <p className="pb-1.5 text-sm text-muted-foreground">
                      {fill(t("achievements.earnedOf"), { earned: earnedCount, total: achievements.length })}
                    </p>
                  )}
                </div>
                <ProgressBar
                  value={into}
                  max={step}
                  label={fill(t("achievements.xpOf"), { current: into, total: step })}
                  className="h-3"
                  trackClassName="bg-muted"
                  fillClassName="bg-linear-to-r from-warning to-success"
                />
                <p className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                  <span className="tabular-nums">{fill(t("achievements.xpOf"), { current: into, total: step })}</span>
                  <span>{fill(t("achievements.xpToNext"), { xp: toNext, level: level + 1 })}</span>
                </p>
              </div>
            )}

            <div className="rounded-xl border border-warning/30 bg-warning/10 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-warning-strong">{t("achievements.next")}</p>
              {achievementsQuery.isLoading ? (
                <CardSkeleton lines={2} className="mt-2 border-0 bg-transparent p-0 shadow-none" />
              ) : next ? (
                <div className="mt-2 flex items-start gap-3">
                  <AchievementIcon achievement={next} earned={false} />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="font-medium">{next.title}</p>
                    <p className="text-sm text-muted-foreground">{ruleText(next)}</p>
                    {progressBar(next)}
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-sm">{t("achievements.allDone")}</p>
              )}
            </div>
          </div>
        </Section>

        <Section title={t("achievements.listTitle")} description={t("achievements.listHint")}>
          {achievementsQuery.isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <CardSkeleton key={i} lines={2} />
              ))}
            </div>
          ) : achievementsQuery.isError ? (
            <ErrorState onRetry={() => achievementsQuery.refetch()} retrying={achievementsQuery.isFetching} />
          ) : (
            <div className="space-y-6">
              {groups.map((group) => (
                <section key={group.id} aria-labelledby={`cat-${group.id}`} className="space-y-3">
                  <div className="flex items-baseline justify-between gap-3 border-b pb-2">
                    <h3 id={`cat-${group.id}`} className="font-medium">
                      {categoryName(group.id)}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {fill(t("achievements.earnedOf"), { earned: group.items.filter((a) => a.earned_at).length, total: group.items.length })}
                    </p>
                  </div>
                  <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {group.items.map((a) => {
                      const earned = !!a.earned_at;
                      const tone = toneOf(a.category);
                      return (
                        <li
                          key={a.id}
                          className={cn(
                            "flex items-start gap-3 rounded-xl border p-3",
                            earned ? cn("bg-linear-to-br via-card to-card", tone.card) : "bg-card",
                          )}
                        >
                          <AchievementIcon achievement={a} earned={earned} />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className={cn("font-medium", !earned && "text-muted-foreground")}>{a.title}</p>
                              <span
                                className={cn(
                                  "shrink-0 rounded-full px-2 py-0.5 text-xs tabular-nums",
                                  earned ? cn(tone.chip, "font-medium") : "bg-muted text-muted-foreground",
                                )}
                              >
                                {fill(t("achievements.xpReward"), { xp: a.xp_reward })}
                              </span>
                            </div>
                            <p className="text-sm text-muted-foreground">{ruleText(a)}</p>
                            {earned ? (
                              <p className="flex items-center gap-1 text-xs font-medium text-success">
                                <Check className="h-3.5 w-3.5" aria-hidden />
                                {fill(t("achievements.earnedOn"), { date: dateFormat.format(new Date(a.earned_at!)) })}
                              </p>
                            ) : (
                              <>
                                <span className="sr-only">{t("achievements.locked")}</span>
                                {progressBar(a, "pt-1")}
                              </>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </Section>
      </div>

      <LevelUpDialog open={showLevelUp} onClose={closeLevelUp} oldLevel={oldLevel} newLevel={newLevel} />
    </div>
  );
};

/** The achievement's icon in its category colour, grey with a lock until earned. */
function AchievementIcon({ achievement, earned }: { achievement: Achievement; earned: boolean }) {
  const Icon = ICONS[achievement.icon] ?? Trophy;
  return (
    <span
      className={cn(
        "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg",
        earned ? toneOf(achievement.category).chip : "bg-muted text-muted-foreground",
      )}
    >
      <Icon className="h-5 w-5" aria-hidden />
      {!earned && (
        <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border bg-card">
          <Lock className="h-3 w-3" aria-hidden />
        </span>
      )}
    </span>
  );
}

export default Achievements;

import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { differenceInDays } from "date-fns";
import { BarChart2, Flame, HeartPulse, Moon, Smile, Target } from "lucide-react";
import ActivityFeed from "@/components/ActivityFeed";
import LevelUpDialog from "@/components/LevelUpDialog";
import ProactiveIntervention from "@/components/ProactiveIntervention";
import { CrisisHelp } from "@/components/chatbot/CrisisHelp";
import { ErrorState } from "@/components/blocks/ErrorState";
import { MetricCard } from "@/components/blocks/MetricCard";
import { CardSkeleton, PageLoading } from "@/components/blocks/PageLoading";
import { PlanBand, type PlanStep } from "@/components/blocks/PlanBand";
import { WeekStrip } from "@/components/blocks/WeekStrip";
import RecentCommunityCard from "@/components/community/RecentCommunityCard";
import { RecoveryHero } from "@/components/dashboard/RecoveryHero";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useChatHead } from "@/contexts/ChatHeadContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { thisWeekStart, useDashboardData } from "@/hooks/useDashboardData";
import { useLevelUp } from "@/hooks/useLevelUp";
import { useSessionManager } from "@/hooks/useSessionManager";
import { fill, type TranslationKey } from "@guru/shared/i18n";
import { dayKey } from "@guru/shared/logic/dates";
import { MOODS, moodFor } from "@guru/shared/logic/mood";
import { getMyProfile, type PrivacySettings } from "@guru/shared/api/profileService";

const TRENDS: Record<string, TranslationKey> = {
  positive: "dashboard.trend.positive",
  stable: "dashboard.trend.stable",
  neutral: "dashboard.trend.stable",
  challenging: "dashboard.trend.challenging",
};

const Dashboard = () => {
  // RequireAuth (App.tsx) sends signed-out visitors to /auth.
  const { user } = useAuth();
  const { openChat } = useChatHead();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [weekStart, setWeekStart] = useState(() => thisWeekStart());
  const [selectedDay, setSelectedDay] = useState<string>();

  // Session expiry check
  useSessionManager();

  const {
    data: profile,
    refetch: refetchProfile,
    isError: profileFailed,
    isFetching: profileFetching,
  } = useQuery({
    queryKey: ["profile", user?.id],
    queryFn: async () => {
      const data = await getMyProfile();
      if (!data?.onboarding_completed) navigate("/onboarding");
      return data;
    },
    enabled: !!user,
  });

  const data = useDashboardData(user?.id, weekStart);
  const { showLevelUp, oldLevel, newLevel, closeLevelUp } = useLevelUp(profile);

  if (!profile) {
    return profileFailed ? (
      <ErrorState onRetry={() => refetchProfile()} retrying={profileFetching} className="min-h-full justify-center" />
    ) : (
      <PageLoading cards={6} className="max-w-7xl" />
    );
  }

  const hour = new Date().getHours();
  const greeting = t(
    hour < 12 ? "dashboard.greeting.morning" : hour < 18 ? "dashboard.greeting.afternoon" : "dashboard.greeting.evening",
  );

  // The status line says only what the data shows; parts that haven't loaded are left out.
  const daysSober = profile.sobriety_start_date ? differenceInDays(new Date(), new Date(profile.sobriety_start_date)) : null;
  const status = [
    daysSober !== null && daysSober >= 0 ? fill(t("dashboard.status.day"), { days: daysSober }) : null,
    data.checkInsLoaded ? t(data.checkedInToday ? "dashboard.status.checkedIn" : "dashboard.status.notYet") : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const lastMood = moodFor(data.lastMood);
  const moodName = (score: number) => {
    const mood = MOODS.find((m) => m.score === score);
    return mood ? t(mood.labelKey) : String(score);
  };

  const steps: PlanStep[] = [
    { id: "check-in", label: t("dashboard.plan.checkIn"), done: data.checkedInToday, to: "/check-in" },
    !data.goals || data.goals.active === 0
      ? { id: "goal", label: t("dashboard.plan.firstGoal"), done: false, to: "/goals" }
      : data.goals.next
        ? { id: "goal", label: fill(t("dashboard.plan.goal"), { title: data.goals.next.title }), done: false, to: "/goals" }
        : { id: "goal", label: t("dashboard.plan.goalsDone"), done: true, to: "/goals" },
    { id: "coping", label: t("dashboard.plan.coping"), done: data.copedToday, to: "/coping" },
  ];

  const selected = selectedDay ? data.byDay.get(selectedDay) : undefined;
  const selectedMood = moodFor(selected?.mood);

  return (
    <div className="relative flex min-h-full flex-1 flex-col">
      {/* The crisis lines, one tap from the home page as well as the coach (#269). */}
      <PageHeader
        title={`${greeting}, ${profile.pseudonym}`}
        subtitle={status || t("hint.dashboard")}
        actions={<CrisisHelp />}
        className="max-w-7xl"
      />

      <div className="mx-auto w-full max-w-7xl space-y-4 px-4 pb-6 pt-4 sm:space-y-6">
        {/* The days count leads, as on the old Dashboard (#151). */}
        <RecoveryHero
          userId={profile.id}
          startDate={profile.sobriety_start_date}
          addictionType={profile.addiction_type ?? null}
          shareAnonymously={!(profile.privacy_settings as PrivacySettings | null | undefined)?.share_milestones}
          onRelapseRecorded={() => refetchProfile()}
        />

        <WeekStrip
          checkIns={data.weekDays}
          onSelectDay={setSelectedDay}
          selected={selectedDay}
          onWeekChange={(start) => {
            setWeekStart(start);
            setSelectedDay(undefined);
          }}
        >
          {!selectedDay ? (
            <p className="text-sm text-muted-foreground">{t("dashboard.day.pick")}</p>
          ) : selected ? (
            <div className="space-y-1 text-sm" aria-live="polite">
              <p className="font-medium">
                {selectedMood ? `${selectedMood.emoji} ${t(selectedMood.labelKey)}` : selected.mood}
                {selected.urge_intensity !== null && (
                  <span className="font-normal text-muted-foreground"> · {fill(t("dashboard.day.urge"), { n: selected.urge_intensity })}</span>
                )}
              </p>
              {selected.notes && <p className="line-clamp-2 text-muted-foreground">{selected.notes}</p>}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2" aria-live="polite">
              <p className="text-sm text-muted-foreground">{t("dashboard.day.none")}</p>
              {selectedDay === dayKey(new Date()) && (
                <Button asChild size="sm" className="min-h-11">
                  <Link to="/check-in">{t("dashboard.action.checkIn")}</Link>
                </Button>
              )}
            </div>
          )}
        </WeekStrip>

        <section aria-labelledby="metrics-title">
          <h2 id="metrics-title" className="sr-only">
            {t("dashboard.metrics")}
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
            <MetricCard
              icon={Flame}
              tone="amber"
              label={t("dashboard.metric.streak")}
              loading={data.loading.checkIns}
              value={data.streakAlive && profile.current_streak ? profile.current_streak : null}
              unit={t(profile.current_streak === 1 ? "dashboard.unit.day" : "dashboard.unit.days")}
              caption={
                profile.longest_streak === 1
                  ? t("dashboard.metric.streakBestOne")
                  : profile.longest_streak
                    ? fill(t("dashboard.metric.streakBest"), { days: profile.longest_streak })
                    : undefined
              }
              trend={{ kind: "dots", days: data.last7 }}
              to="/progress"
              empty={{
                message: t("dashboard.metric.streakEmpty"),
                action: data.checkedInToday ? undefined : { label: t("dashboard.action.checkIn"), to: "/check-in" },
              }}
            />
            <MetricCard
              icon={Smile}
              tone="rose"
              label={t("dashboard.metric.mood")}
              loading={data.loading.checkIns}
              value={lastMood ? `${lastMood.emoji} ${t(lastMood.labelKey)}` : null}
              caption={t("dashboard.metric.moodCaption")}
              trend={data.moodPoints.length > 1 ? { kind: "sparkline", points: data.moodPoints, format: moodName } : undefined}
              to="/progress"
              empty={{ message: t("dashboard.metric.moodEmpty"), action: { label: t("dashboard.action.checkIn"), to: "/check-in" } }}
            />
            <MetricCard
              icon={Moon}
              tone="violet"
              label={t("dashboard.metric.sleep")}
              loading={data.loading.biometrics}
              value={data.sleep ? data.sleep.average.toFixed(1) : null}
              unit={t("dashboard.unit.hours")}
              caption={t("dashboard.metric.sleepCaption")}
              trend={data.sleep && data.sleep.points.length > 1 ? { kind: "sparkline", points: data.sleep.points } : undefined}
              to="/wearables"
              empty={{ message: t("dashboard.metric.sleepEmpty"), action: { label: t("dashboard.metric.connect"), to: "/wearables" } }}
            />
            <MetricCard
              icon={HeartPulse}
              tone="coral"
              label={t("dashboard.metric.heart")}
              loading={data.loading.biometrics}
              value={data.heart ? data.heart.latest : null}
              unit={t("dashboard.unit.bpm")}
              caption={t("dashboard.metric.heartCaption")}
              trend={data.heart && data.heart.points.length > 1 ? { kind: "sparkline", points: data.heart.points } : undefined}
              to="/wearables"
              empty={{ message: t("dashboard.metric.heartEmpty"), action: { label: t("dashboard.metric.connect"), to: "/wearables" } }}
            />
            <MetricCard
              icon={Target}
              tone="green"
              label={t("dashboard.metric.goals")}
              loading={data.loading.goals}
              value={data.goals && data.goals.active > 0 ? `${data.goals.doneToday} / ${data.goals.active}` : null}
              caption={t("dashboard.metric.goalsCaption")}
              to="/goals"
              empty={{ message: t("dashboard.metric.goalsEmpty"), action: { label: t("dashboard.metric.goalsAdd"), to: "/goals" } }}
            />
            <MetricCard
              icon={BarChart2}
              tone="blue"
              label={t("dashboard.metric.pattern")}
              loading={data.loading.patterns}
              value={data.patterns ? t(TRENDS[data.patterns.trend] ?? "dashboard.trend.stable") : null}
              caption={
                data.patterns?.avgUrge
                  ? fill(t("dashboard.metric.patternCaption"), { avg: data.patterns.avgUrge, count: data.patterns.totalCheckIns ?? 0 })
                  : undefined
              }
              to="/progress"
              empty={{ message: t("dashboard.metric.patternEmpty") }}
            />
          </div>
        </section>

        {data.loading.checkIns || data.loading.goals ? <CardSkeleton lines={2} /> : <PlanBand steps={steps} />}

        <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
          <RecentCommunityCard />
          <ActivityFeed />
        </div>
      </div>

      <ProactiveIntervention onOpenChat={() => openChat("full")} />

      <LevelUpDialog open={showLevelUp} onClose={closeLevelUp} oldLevel={oldLevel} newLevel={newLevel} />
    </div>
  );
};

export default Dashboard;

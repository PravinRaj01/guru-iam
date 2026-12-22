import { useEffect } from "react";
import { useNavigate } from "react-router";
import { listGoals } from "@/services/goalsService";
import { listCheckIns } from "@/services/recoveryService";
import { getMyProfile } from "@/services/profileService";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery } from "@tanstack/react-query";
import { differenceInDays, differenceInHours } from "date-fns";
import StatCard from "@/components/StatCard";
import ActivityFeed from "@/components/ActivityFeed";
import MilestonesBadges from "@/components/MilestonesBadges";
import MotivationCard from "@/components/MotivationCard";
import SobrietyCounter from "@/components/SobrietyCounter";
import { WeeklyPatternsCard } from "@/components/AIInsightsCard";
import { Calendar, Target, Heart, TrendingUp } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useChatHead } from "@/contexts/ChatHeadContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import RecentCommunityCard from "@/components/community/RecentCommunityCard";
import LevelUpDialog from "@/components/LevelUpDialog";
import { useLevelUp } from "@/hooks/useLevelUp";

import HealthStatusCard from "@/components/HealthStatusCard";
import { useSessionManager } from "@/hooks/useSessionManager";
import { useLanguage } from "@/contexts/LanguageContext";
import ProactiveIntervention from "@/components/ProactiveIntervention";

const Dashboard = () => {
  // RequireAuth (App.tsx) sends signed-out visitors to /auth.
  const { user } = useAuth();
  const { openChat } = useChatHead();
  const navigate = useNavigate();
  const { t } = useLanguage();
  
  // Session expiry check
  useSessionManager();

  const { data: profile, refetch: refetchProfile } = useQuery({
    queryKey: ["profile", user?.id],
    queryFn: async () => {
      if (!user) return null;
      const data = await getMyProfile();
      
      if (!data?.onboarding_completed) {
        navigate("/onboarding");
      }
      
      return data;
    },
    enabled: !!user,
  });

  const { data: checkInsCount } = useQuery({
    queryKey: ["check-ins-count", user?.id],
    queryFn: async () => {
      if (!user) return 0;
      const weekAgo = new Date();
      weekAgo.setDate(weekAgo.getDate() - 7);
      
      const data = await listCheckIns({ since: weekAgo.toISOString() });
      return data.length;
    },
    enabled: !!user,
  });

  const { data: goalsData } = useQuery({
    queryKey: ["goals-data", user?.id],
    queryFn: async () => {
      if (!user) return { completed: 0, total: 0 };
      
      const data = await listGoals();
      return {
        completed: data?.filter(g => g.completed).length || 0,
        total: data?.length || 0
      };
    },
    enabled: !!user,
  });

  const { showLevelUp, oldLevel, newLevel, closeLevelUp } = useLevelUp(profile);

  if (!user || !profile) {
    return (
      <div className="min-h-full flex items-center justify-center">
        <div className="animate-pulse text-muted-foreground">{t("dashboard.loading")}</div>
      </div>
    );
  }

  const daysSober = differenceInDays(new Date(), new Date(profile.sobriety_start_date));
  const hoursSober = differenceInHours(new Date(), new Date(profile.sobriety_start_date));

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return t("dashboard.greeting.morning");
    if (hour < 18) return t("dashboard.greeting.afternoon");
    return t("dashboard.greeting.evening");
  };

  return (
    <div className="flex-1 flex flex-col min-h-full relative">
      <PageHeader
        title={`${getGreeting()}, ${profile.pseudonym}`}
        subtitle={t("hint.dashboard")}
        className="max-w-7xl"
      />

      <main className="flex-1 px-4 pb-6 pt-4 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6 max-w-7xl mx-auto">
          <div className="lg:col-span-2 space-y-4 sm:space-y-6">
            <SobrietyCounter
              startDate={profile.sobriety_start_date}
              onRelapseRecorded={refetchProfile}
            />
            
            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
              <StatCard
                title={t("dashboard.daysSober")}
                value={daysSober}
                subtitle={t("dashboard.daysSober.subtitle")}
                icon={Calendar}
                gradient="bg-warning"
                className="col-span-2"
              />
              <StatCard
                title={t("dashboard.totalHours")}
                value={hoursSober}
                subtitle={t("dashboard.totalHours.subtitle")}
                icon={TrendingUp}
                gradient="bg-gradient-primary"
              />
              <StatCard
                title={t("dashboard.checkIns")}
                value={checkInsCount || 0}
                subtitle={t("dashboard.checkIns.subtitle")}
                icon={Heart}
                gradient="bg-success"
              />
              <StatCard
                title={t("dashboard.goalsMet")}
                value={`${goalsData?.completed || 0}`}
                subtitle={`${t("dashboard.goalsMet.subtitle")} ${goalsData?.total || 0}`}
                icon={Target}
                gradient="bg-brand"
              />
              <StatCard
                title={t("dashboard.streak")}
                value={`${daysSober}d`}
                subtitle={t("dashboard.streak.subtitle")}
                gradient="bg-gradient-purple"
              />
            </div>

            <MilestonesBadges startDate={profile.sobriety_start_date} />
            <WeeklyPatternsCard />
            <MotivationCard />
          </div>

          <div className="lg:col-span-1 space-y-4 sm:space-y-6">
            <HealthStatusCard />
            <RecentCommunityCard />
            <ActivityFeed />
          </div>
        </div>
      </main>

      <ProactiveIntervention onOpenChat={() => openChat("full")} />
      
      <LevelUpDialog
        open={showLevelUp}
        onClose={closeLevelUp}
        oldLevel={oldLevel}
        newLevel={newLevel}
      />
    </div>
  );
};

export default Dashboard;

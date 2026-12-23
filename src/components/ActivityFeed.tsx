import { Section } from "@/components/blocks/Section";
import { EmptyState } from "@/components/blocks/EmptyState";
import { ListSkeleton } from "@/components/blocks/PageLoading";
import { Trophy, Heart, BookOpen, Target, AlertCircle, MessageSquare, Users, type LucideIcon } from "lucide-react";
import { CommunityMilestone } from "./CommunityMilestone";
import { useQuery } from "@tanstack/react-query";
import { listPosts } from "@guru/shared/api/communityService";
import { listGoals } from "@guru/shared/api/goalsService";
import { listCheckIns, listRelapses } from "@guru/shared/api/recoveryService";
import { listJournalEntries } from "@guru/shared/api/journalService";
import { auth } from "@guru/shared/api/authService";
import { getMyProfile } from "@guru/shared/api/profileService";
import { formatDistanceToNow, differenceInDays } from "date-fns";
import { useLanguage } from "@/contexts/LanguageContext";

const ActivityFeed = ({ className }: { className?: string }) => {
  const { t } = useLanguage();

  const { data: activities, isLoading } = useQuery({
    queryKey: ["activity-feed"],
    queryFn: async () => {
      const { data: { user } } = await auth.getUser();
      if (!user) return [];

      const activityList: Array<{
        type: string;
        icon: LucideIcon;
        message: string;
        time: string;
        color: string;
        timestamp: Date;
        milestone_days?: number;
        anonymous?: boolean;
      }> = [];

      // Get profile for milestone calculations
      const profile = await getMyProfile().catch(() => null);

      if (profile) {
        const daysSober = differenceInDays(new Date(), new Date(profile.sobriety_start_date));
        const milestones = [1, 7, 30, 90, 180, 365];
        const achievedMilestones = milestones.filter(m => daysSober >= m && daysSober <= m + 7);
        
        if (achievedMilestones.length > 0) {
          const latestMilestone = Math.max(...achievedMilestones);
          activityList.push({
            type: "milestone",
            icon: Trophy,
            message: `${latestMilestone}-${t("checkIn.days")} ${t("activity.milestone")}`,
            time: "Recently",
            color: "text-success",
            timestamp: new Date(),
          });
        }
      }

      // Get recent check-ins
      const checkIns = await listCheckIns({ limit: 1 }).catch(() => null);

      if (checkIns && checkIns.length > 0) {
        activityList.push({
          type: "checkin",
          icon: Heart,
          message: t("activity.checkIn"),
          time: formatDistanceToNow(new Date(checkIns[0].created_at), { addSuffix: true }),
          color: "text-primary",
          timestamp: new Date(checkIns[0].created_at),
        });
      }

      // Get recent journal entries
      const journalEntries = await listJournalEntries({ limit: 1 }).catch(() => null);

      if (journalEntries && journalEntries.length > 0) {
        activityList.push({
          type: "journal",
          icon: BookOpen,
          message: t("activity.journal"),
          time: formatDistanceToNow(new Date(journalEntries[0].created_at), { addSuffix: true }),
          color: "text-brand",
          timestamp: new Date(journalEntries[0].created_at),
        });
      }

      // Get recent goals progress
      const goals = await listGoals()
        .then((all) => all.slice(0, 1))
        .catch(() => null);

      // Get community interactions
      const communityInteractions = await listPosts({ limit: 5 }).catch(() => null);

      if (communityInteractions) {
        communityInteractions.forEach((interaction) => {
          if (interaction.type === "milestone_share") {
            activityList.push({
              type: "community_milestone",
              icon: Users,
              message: interaction.message || t("activity.milestone"),
              time: formatDistanceToNow(new Date(interaction.created_at!), { addSuffix: true }),
              color: "text-success",
              timestamp: new Date(interaction.created_at!),
              anonymous: interaction.anonymous ?? undefined,
            });
          } else if (interaction.type === "support_given" || interaction.type === "support_received") {
            activityList.push({
              type: "community_support",
              icon: MessageSquare,
              message: interaction.message || "Community support",
              time: formatDistanceToNow(new Date(interaction.created_at!), { addSuffix: true }),
              color: "text-primary",
              timestamp: new Date(interaction.created_at!),
            });
          }
        });
      }

      if (goals && goals.length > 0) {
        activityList.push({
          type: "goal",
          icon: Target,
          message: goals[0].completed ? t("activity.goalComplete") : t("activity.goalProgress"),
          time: formatDistanceToNow(new Date(goals[0].created_at), { addSuffix: true }),
          color: "text-warning-strong",
          timestamp: new Date(goals[0].created_at),
        });
      }

      // Get recent relapses
      const relapses = await listRelapses({ limit: 1 }).catch(() => null);

      if (relapses && relapses.length > 0) {
        activityList.push({
          type: "relapse",
          icon: AlertCircle,
          message: t("activity.relapse"),
          time: formatDistanceToNow(new Date(relapses[0].relapse_date), { addSuffix: true }),
          color: "text-destructive",
          timestamp: new Date(relapses[0].relapse_date),
        });
      }

      return activityList.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime()).slice(0, 5);
    },
  });

  return (
    <Section
      title={t("activity.title")}
      description={t("dashboard.activity.hint")}
      className={className}
    >
      {isLoading ? (
        <ListSkeleton rows={3} />
      ) : !activities || activities.length === 0 ? (
        <EmptyState
          icon={Heart}
          title={t("activity.noActivity")}
          description={t("activity.startCheckin")}
          action={{ label: t("dashboard.action.checkIn"), to: "/check-in" }}
          className="py-4"
        />
      ) : (
        <ul className="space-y-4">
          {activities.map((activity, index) => {
            const Icon = activity.icon;
            return (
              <li key={index} className="flex items-start gap-3">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted ${activity.color}`}>
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">{activity.message}</p>
                  <p className="mt-0.5 text-caption text-muted-foreground">{activity.time}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
};

export default ActivityFeed;
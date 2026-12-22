import { useQuery } from "@tanstack/react-query";
import { Award, Calendar, Medal, TrendingUp, Users } from "lucide-react";
import { apiClient } from "@/services/apiClient";
import { useUserStatsRealtime } from "@/hooks/useAdminRealtime";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { MetricCard } from "@/components/blocks/MetricCard";
import { RankedBars } from "@/components/blocks/RankedBars";
import { Section } from "@/components/blocks/Section";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * User stats (#133): where members are today, across everyone. It's a
 * snapshot, not a period, so there's no date range.
 */

interface AdminUserStats {
  total_users: number;
  avg_streak: number;
  max_streak: number;
  avg_level: number;
  total_check_ins: number;
  total_achievements: number;
  level_distribution: { level: number; count: number }[];
  streak_distribution: { label: string; min: number; max: number | null; count: number }[];
}

const days = (n: number) => `${n.toLocaleString()} ${n === 1 ? "day" : "days"}`;

export default function UserStats() {
  useUserStatsRealtime();

  // Worked out on the server across all members; no one's rows come back
  const { data: s, isLoading } = useQuery({
    queryKey: ["admin-user-stats"],
    queryFn: () => apiClient.get<AdminUserStats>("/admin/stats/users"),
  });

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <AdminPageHeader icon={Users} title="User stats" description="Where members are today: streaks, levels and achievements, across everyone." />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <MetricCard icon={Users} label="Members" value={s?.total_users.toLocaleString()} loading={isLoading} />
        <MetricCard icon={TrendingUp} label="Average streak" value={s ? days(s.avg_streak) : undefined} loading={isLoading} tone="green" />
        <MetricCard icon={Calendar} label="Longest streak" value={s ? days(s.max_streak) : undefined} loading={isLoading} tone="amber" />
        <MetricCard icon={Award} label="Average level" value={s?.avg_level.toFixed(1)} loading={isLoading} tone="violet" />
        <MetricCard icon={Medal} label="Achievements earned" value={s?.total_achievements.toLocaleString()} loading={isLoading} tone="blue" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Current streaks" description="How many days sober members are on today, in bands.">
          {isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <RankedBars
              ordered
              shares
              items={(s?.streak_distribution ?? []).map((b) => ({ name: `${b.label} days`, value: b.count }))}
              emptyText="No members yet."
            />
          )}
        </Section>

        <Section title="Levels" description="How many members are at each level, lowest first.">
          {isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <RankedBars
              ordered
              items={(s?.level_distribution ?? []).map((l) => ({ name: `Level ${l.level}`, value: l.count }))}
              emptyText="No members yet."
            />
          )}
        </Section>
      </div>
    </div>
  );
}

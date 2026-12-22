import { useState } from "react";
import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { MetricCard } from "@/components/blocks/MetricCard";
import { RankedBars } from "@/components/blocks/RankedBars";
import { Section } from "@/components/blocks/Section";
import { apiClient } from "@/services/apiClient";
import { useAdminPanelRealtime } from "@/hooks/useAdminRealtime";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  Bot,
  CheckCircle2,
  Loader2,
  Shield,
  Target,
  Users,
  XCircle,
} from "lucide-react";

/**
 * The admin dashboard (#133): totals across every member, counted on the
 * server, then the AI coach, errors, interventions and tools, each linking to
 * its own page. No one's entries or messages reach this screen.
 */

interface AdminUsageStats {
  total_users: number;
  total_check_ins: number;
  total_goals: number;
  total_journals: number;
  total_ai_calls: number;
}

interface AdminAIStats {
  total_calls: number;
  avg_response_ms: number;
  error_rate: number;
  calls_today: number;
  calls_this_week: number;
  tool_usage: Record<string, number>;
}

interface AdminInterventionStats {
  total: number;
  by_type: Record<string, number>;
}

interface AdminRecentError {
  function_name: string;
  error_message: string;
  created_at: string;
}

interface PushUser {
  id: string;
  pseudonym: string | null;
  subscribed: boolean;
}

const AdminPanel = () => {
  const { isAdmin, isLoading: authLoading } = useAdminAuth();
  const queryClient = useQueryClient();
  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const [sendingNotification, setSendingNotification] = useState(false);
  const [notificationResult, setNotificationResult] = useState<{ success: boolean; message: string } | null>(null);

  // Enable real-time updates
  useAdminPanelRealtime();

  // Totals across all users, worked out on the server (no user's rows come back)
  const { data: usageStats, isLoading: statsLoading } = useQuery({
    queryKey: ["admin-usage-stats"],
    queryFn: async () => {
      const s = await apiClient.get<AdminUsageStats>("/admin/stats/usage");
      return {
        totalUsers: s.total_users,
        totalCheckIns: s.total_check_ins,
        totalGoals: s.total_goals,
        totalJournals: s.total_journals,
        totalAiCalls: s.total_ai_calls,
      };
    },
    enabled: isAdmin,
  });

  // AI performance, with "today" in the admin's own time zone
  const { data: aiMetrics, isLoading: aiLoading } = useQuery({
    queryKey: ["admin-ai-metrics"],
    queryFn: async () => {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const s = await apiClient.get<AdminAIStats>(`/admin/stats/ai?tz=${encodeURIComponent(tz)}`);
      return {
        avgResponseTime: s.avg_response_ms,
        totalCalls: s.total_calls,
        errorRate: s.error_rate.toFixed(2),
        toolUsage: s.tool_usage,
        callsToday: s.calls_today,
        callsThisWeek: s.calls_this_week,
      };
    },
    enabled: isAdmin,
  });

  // Intervention stats (anonymized)
  const { data: interventionStats } = useQuery({
    queryKey: ["admin-intervention-stats"],
    queryFn: async () => {
      const s = await apiClient.get<AdminInterventionStats>("/admin/stats/interventions");
      return { totalInterventions: s.total, typeBreakdown: s.by_type };
    },
    enabled: isAdmin,
  });

  // Recent errors (technical only - no user content)
  const { data: recentErrors } = useQuery({
    queryKey: ["admin-recent-errors"],
    queryFn: () => apiClient.get<AdminRecentError[]>("/admin/errors/recent?limit=10"),
    enabled: isAdmin,
  });

  // Users for the test notification, with whether their notifications are on
  const {
    data: pushUsers,
    isLoading: pushUsersLoading,
    isError: pushUsersFailed,
    refetch: refetchPushUsers,
  } = useQuery({
    queryKey: ["admin-push-users"],
    queryFn: () => apiClient.get<PushUser[]>("/admin/push/users"),
    enabled: isAdmin,
  });
  const usersOn = pushUsers?.filter((u) => u.subscribed) ?? [];
  const usersOff = pushUsers?.filter((u) => !u.subscribed) ?? [];
  // Only a user with notifications on can be picked; if their subscription
  // goes away (a 410 removes it), the picker falls back to empty.
  const selectedUser = usersOn.find((u) => u.id === selectedUserId);
  const displayName = (user: PushUser) => user.pseudonym || "Anonymous User";

  const handleSendTestNotification = async () => {
    if (!selectedUser) return;
    setSendingNotification(true);
    setNotificationResult(null);
    try {
      await apiClient.post("/admin/push/test", { user_id: selectedUser.id });
      setNotificationResult({
        success: true,
        message: `Sent to ${displayName(selectedUser)}. It should show on their device in a few seconds.`,
      });
    } catch (error: unknown) {
      console.error("Failed to send test notification:", error);
      const message = error instanceof Error ? error.message : "Couldn't send the notification.";
      setNotificationResult({ success: false, message });
      // A 410 removed an expired subscription: show the user as off.
      queryClient.invalidateQueries({ queryKey: ["admin-push-users"] });
    } finally {
      setSendingNotification(false);
    }
  };

  if (authLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center space-y-4">
          <Skeleton className="h-12 w-12 rounded-full mx-auto" />
          <Skeleton className="h-4 w-32 mx-auto" />
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return null;
  }

  const isLoading = statsLoading || aiLoading;

  const tools = Object.entries(aiMetrics?.toolUsage ?? {}).map(([name, value]) => ({ name, value }));
  const types = Object.entries(interventionStats?.typeBreakdown ?? {}).map(([name, value]) => ({
    name: name.replace(/_/g, " "),
    value,
  }));
  const errors = recentErrors?.slice(0, 5) ?? [];

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <AdminPageHeader
        icon={Shield}
        title="Admin dashboard"
        description="Totals across every member, counted on the server. No one's entries or messages are shown here."
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <MetricCard icon={Users} label="Members" value={usageStats?.totalUsers.toLocaleString()} loading={isLoading} />
        <MetricCard icon={Activity} label="Check-ins" value={usageStats?.totalCheckIns.toLocaleString()} loading={isLoading} tone="green" />
        <MetricCard icon={Target} label="Goals" value={usageStats?.totalGoals.toLocaleString()} loading={isLoading} tone="amber" />
        <MetricCard icon={BookOpen} label="Journal entries" value={usageStats?.totalJournals.toLocaleString()} loading={isLoading} tone="violet" />
        <MetricCard icon={Bot} label="AI calls" value={usageStats?.totalAiCalls.toLocaleString()} loading={isLoading} tone="blue" to="/admin/ai-analytics" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          title="AI coach"
          description="How fast the coach answers and how often a call fails, over every call."
          actions={<OpenLink to="/admin/ai-analytics" label="AI analytics" />}
        >
          <dl className="grid grid-cols-2 gap-3">
            <Figure label="Average response" value={`${(aiMetrics?.avgResponseTime ?? 0).toLocaleString()} ms`} loading={isLoading} />
            <Figure label="Error rate" value={`${aiMetrics?.errorRate ?? 0}%`} loading={isLoading} />
            <Figure label="Calls today" value={(aiMetrics?.callsToday ?? 0).toLocaleString()} loading={isLoading} />
            <Figure label="Calls this week" value={(aiMetrics?.callsThisWeek ?? 0).toLocaleString()} loading={isLoading} />
          </dl>
        </Section>

        <Section
          title="Recent errors"
          description="The latest failed AI calls: the function and its technical message only."
          actions={<OpenLink to="/admin/errors" label="Error logs" />}
        >
          {errors.length > 0 ? (
            <ul className="divide-y">
              {errors.map((error, i) => (
                <li key={i} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="outline" className="font-mono text-xs">{error.function_name}</Badge>
                      <time className="text-xs text-muted-foreground" dateTime={error.created_at}>
                        {new Date(error.created_at).toLocaleString()}
                      </time>
                    </div>
                    <p className="mt-1 truncate font-mono text-xs text-muted-foreground" title={error.error_message}>
                      {error.error_message}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
              No recent errors.
            </p>
          )}
        </Section>

        <Section
          title="Interventions"
          description={`${(interventionStats?.totalInterventions ?? 0).toLocaleString()} AI calls where the coach stepped in, in chat or on its own, by kind.`}
          actions={<OpenLink to="/admin/interventions" label="Interventions" />}
        >
          <RankedBars items={types} shares emptyText="The coach hasn't stepped in yet." />
        </Section>

        <Section
          title="Most used tools"
          description="The tools the coach called most, over every call."
          actions={<OpenLink to="/admin/ai-analytics" label="AI analytics" />}
        >
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-5 w-full" />
              ))}
            </div>
          ) : (
            <RankedBars items={tools.sort((a, b) => b.value - a.value).slice(0, 7)} emptyText="The coach hasn't used a tool yet." />
          )}
        </Section>
      </div>

      <Section
        title="Test notification"
        description="Sends a fixed test message to one member's device, to check notifications work. Only members with notifications on can get it."
      >
        <div className="max-w-md space-y-4">
          <div className="space-y-2">
            <label htmlFor="push-test-user" className="text-sm font-medium">
              Member
            </label>
            <Select
              value={selectedUser ? selectedUserId : ""}
              onValueChange={(id) => {
                setSelectedUserId(id);
                setNotificationResult(null);
              }}
            >
              <SelectTrigger id="push-test-user">
                <SelectValue placeholder={pushUsersLoading ? "Loading members…" : "Choose a member…"} />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>Notifications on ({usersOn.length})</SelectLabel>
                  {usersOn.map((user) => (
                    <SelectItem key={user.id} value={user.id}>
                      {displayName(user)}
                    </SelectItem>
                  ))}
                </SelectGroup>
                {usersOff.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Notifications off ({usersOff.length})</SelectLabel>
                    {usersOff.map((user) => (
                      <SelectItem key={user.id} value={user.id} disabled>
                        {displayName(user)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
            {pushUsersFailed && (
              <p className="text-sm text-destructive">
                Couldn't load the member list.{" "}
                <button type="button" className="underline" onClick={() => refetchPushUsers()}>
                  Try again
                </button>
              </p>
            )}
            {!pushUsersLoading && !pushUsersFailed && usersOn.length === 0 && (
              <p className="text-sm text-muted-foreground">No one has notifications on yet, so there's no one to send a test to.</p>
            )}
          </div>

          <Button onClick={handleSendTestNotification} disabled={!selectedUser || sendingNotification} className="min-h-11 w-full">
            {sendingNotification ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                Sending…
              </>
            ) : (
              <>
                <Bell className="mr-2 h-4 w-4" aria-hidden />
                {selectedUser ? `Send test to ${displayName(selectedUser)}` : "Send test notification"}
              </>
            )}
          </Button>

          {notificationResult && (
            <div
              role="status"
              className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${
                notificationResult.success
                  ? "border-success/20 bg-success/10 text-success"
                  : "border-destructive/20 bg-destructive/10 text-destructive"
              }`}
            >
              {notificationResult.success ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              ) : (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              )}
              <span>{notificationResult.message}</span>
            </div>
          )}
        </div>
      </Section>
    </div>
  );
};

/** A link to the page with the detail, in a section's heading row. */
function OpenLink({ to, label }: { to: string; label: string }) {
  return (
    <Button asChild variant="ghost" size="sm" className="min-h-9">
      <Link to={to}>
        {label}
        <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden />
      </Link>
    </Button>
  );
}

/** One small figure inside a section. */
function Figure({ label, value, loading }: { label: string; value: string; loading: boolean }) {
  return (
    <div className="rounded-lg bg-muted/50 p-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums">{loading ? <Skeleton className="h-8 w-20" /> : value}</dd>
    </div>
  );
}

export default AdminPanel;

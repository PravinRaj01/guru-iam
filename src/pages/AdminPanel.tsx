import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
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
import { apiClient } from "@/services/apiClient";
import { useAdminPanelRealtime } from "@/hooks/useAdminRealtime";
import { 
  Users, 
  Activity, 
  Bot, 
  Clock, 
  TrendingUp, 
  AlertTriangle,
  Wrench,
  Sparkles,
  Shield,
  BarChart3,
  Radio,
  Bell,
  Loader2,
  CheckCircle2,
  XCircle
} from "lucide-react";

/**
 * Admin Panel - Privacy-Safe Opik Dashboard
 * 
 * FEATURES:
 * - Real-time WebSocket updates
 * - Aggregated usage statistics
 * - AI performance metrics
 * - Mobile/tablet responsive layout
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

  return (
    <div className="p-3 sm:p-4 md:p-6 space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-primary/10">
            <Shield className="h-5 w-5 sm:h-6 sm:w-6 text-primary" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold">Admin Dashboard</h1>
            <p className="text-muted-foreground text-xs sm:text-sm">Privacy-safe Opik analytics</p>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:ml-auto">
          <Badge variant="outline" className="flex items-center gap-1">
            <Radio className="h-3 w-3 text-green-500 animate-pulse" />
            <span className="text-xs">Live</span>
          </Badge>
          <Badge variant="outline" className="flex items-center gap-1">
            <Sparkles className="h-3 w-3" />
            <span className="text-xs sm:text-sm">Aggregated Only</span>
          </Badge>
        </div>
      </div>

      {/* Overview Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-4">
        <StatCard title="Total Users" value={usageStats?.totalUsers || 0} icon={Users} loading={isLoading} />
        <StatCard title="Check-ins" value={usageStats?.totalCheckIns || 0} icon={Activity} loading={isLoading} />
        <StatCard title="Goals" value={usageStats?.totalGoals || 0} icon={TrendingUp} loading={isLoading} />
        <StatCard title="Journals" value={usageStats?.totalJournals || 0} icon={BarChart3} loading={isLoading} />
        <StatCard title="AI Calls" value={usageStats?.totalAiCalls || 0} icon={Bot} loading={isLoading} />
      </div>

      {/* AI Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bot className="h-5 w-5" />
              AI Performance
            </CardTitle>
            <CardDescription>Real-time AI Coach metrics</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="p-3 rounded-lg bg-muted/50">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Clock className="h-4 w-4" />
                  Avg Response
                </div>
                <p className="text-2xl font-bold mt-1">
                  {isLoading ? <Skeleton className="h-8 w-20" /> : `${aiMetrics?.avgResponseTime || 0}ms`}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-muted/50">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <AlertTriangle className="h-4 w-4" />
                  Error Rate
                </div>
                <p className="text-2xl font-bold mt-1">
                  {isLoading ? <Skeleton className="h-8 w-16" /> : `${aiMetrics?.errorRate || 0}%`}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="p-3 rounded-lg bg-primary/5 border border-primary/20">
                <p className="text-sm text-muted-foreground">Today</p>
                <p className="text-xl font-semibold">{aiMetrics?.callsToday || 0} calls</p>
              </div>
              <div className="p-3 rounded-lg bg-primary/5 border border-primary/20">
                <p className="text-sm text-muted-foreground">This Week</p>
                <p className="text-xl font-semibold">{aiMetrics?.callsThisWeek || 0} calls</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Wrench className="h-5 w-5" />
              Tool Usage Analytics
            </CardTitle>
            <CardDescription>Most used AI tools</CardDescription>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[200px]">
              {isLoading ? (
                <div className="space-y-2">
                  {[1, 2, 3, 4, 5].map(i => (
                    <Skeleton key={i} className="h-8 w-full" />
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {Object.entries(aiMetrics?.toolUsage || {})
                    .sort(([, a], [, b]) => (b as number) - (a as number))
                    .map(([tool, count]) => (
                      <div key={tool} className="flex items-center justify-between p-2 rounded bg-muted/30">
                        <span className="text-sm font-mono">{tool}</span>
                        <Badge variant="secondary">{count as number}</Badge>
                      </div>
                    ))}
                  {Object.keys(aiMetrics?.toolUsage || {}).length === 0 && (
                    <p className="text-sm text-muted-foreground text-center py-4">
                      No tool usage data yet
                    </p>
                  )}
                </div>
              )}
            </ScrollArea>
          </CardContent>
        </Card>
      </div>

      {/* Test Notifications & Interventions */}
      <div className="grid md:grid-cols-2 gap-6">
        {/* Test Notifications Card */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bell className="h-5 w-5" />
              Test Notifications
            </CardTitle>
            <CardDescription>
              Sends a fixed test message to one user's device. Only users with notifications on
              can get it.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="push-test-user" className="text-sm font-medium">
                User
              </label>
              <Select
                value={selectedUser ? selectedUserId : ""}
                onValueChange={(id) => {
                  setSelectedUserId(id);
                  setNotificationResult(null);
                }}
              >
                <SelectTrigger id="push-test-user">
                  <SelectValue placeholder={pushUsersLoading ? "Loading users…" : "Choose a user…"} />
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
                <p className="text-sm text-red-700 dark:text-red-400">
                  Couldn't load the user list.{" "}
                  <button type="button" className="underline" onClick={() => refetchPushUsers()}>
                    Try again
                  </button>
                </p>
              )}
              {!pushUsersLoading && !pushUsersFailed && usersOn.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No one has notifications on yet, so there's no one to send a test to.
                </p>
              )}
            </div>

            <Button
              onClick={handleSendTestNotification}
              disabled={!selectedUser || sendingNotification}
              className="w-full"
            >
              {sendingNotification ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Sending…
                </>
              ) : (
                <>
                  <Bell className="h-4 w-4 mr-2" />
                  {selectedUser ? `Send test to ${displayName(selectedUser)}` : "Send test notification"}
                </>
              )}
            </Button>

            {notificationResult && (
              <div
                role="status"
                className={`flex items-start gap-2 p-3 rounded-lg text-sm border ${
                  notificationResult.success
                    ? "bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20"
                    : "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20"
                }`}
              >
                {notificationResult.success ? (
                  <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
                ) : (
                  <XCircle className="h-4 w-4 mt-0.5 shrink-0" />
                )}
                <span>{notificationResult.message}</span>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Interventions Card */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" />
              Crisis Interventions
            </CardTitle>
            <CardDescription>Anonymized intervention tracking</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-center py-4">
              <p className="text-4xl font-bold text-primary">
                {interventionStats?.totalInterventions || 0}
              </p>
              <p className="text-sm text-muted-foreground mt-1">Total Interventions</p>
            </div>
            <div className="space-y-2 mt-4">
              {Object.entries(interventionStats?.typeBreakdown || {}).map(([type, count]) => (
                <div key={type} className="flex items-center justify-between p-2 rounded bg-muted/30">
                  <span className="text-sm capitalize">{type.replace(/_/g, " ")}</span>
                  <Badge variant="outline">{count as number}</Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              Recent Errors
            </CardTitle>
            <CardDescription>Technical errors only (no user data)</CardDescription>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[200px]">
              {recentErrors && recentErrors.length > 0 ? (
                <div className="space-y-2">
                  {recentErrors.map((error, i) => (
                    <div key={i} className="p-2 rounded bg-destructive/5 border border-destructive/20 text-sm">
                      <div className="flex items-center justify-between mb-1">
                        <Badge variant="outline" className="text-xs">{error.function_name}</Badge>
                        <span className="text-xs text-muted-foreground">
                          {new Date(error.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-destructive font-mono text-xs truncate">
                        {error.error_message}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground text-center py-4">
                  🎉 No recent errors
                </p>
              )}
            </ScrollArea>
          </CardContent>
        </Card>
      </div>

      {/* Privacy Notice */}
      <Card className="bg-muted/30 border-dashed">
        <CardContent className="py-4">
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <Shield className="h-5 w-5 text-primary" />
            <div>
              <strong>Privacy Notice:</strong> This dashboard only displays aggregated, anonymized data. 
              No individual user information, conversations, or personal recovery details are shown.
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

// Stat Card Component
function StatCard({ 
  title, 
  value, 
  icon: Icon, 
  loading 
}: { 
  title: string; 
  value: number; 
  icon: React.ComponentType<{ className?: string }>; 
  loading: boolean;
}) {
  return (
    <Card>
      <CardContent className="pt-4">
        <div className="flex items-center gap-2 text-muted-foreground mb-2">
          <Icon className="h-4 w-4" />
          <span className="text-sm">{title}</span>
        </div>
        {loading ? (
          <Skeleton className="h-8 w-20" />
        ) : (
          <p className="text-2xl font-bold">{value.toLocaleString()}</p>
        )}
      </CardContent>
    </Card>
  );
}

export default AdminPanel;

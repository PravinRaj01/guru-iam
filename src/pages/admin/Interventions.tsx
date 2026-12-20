import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/services/apiClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { useInterventionsRealtime } from "@/hooks/useAdminRealtime";
import { 
  Activity, 
  Heart,
  Shield,
  CheckCircle2,
  XCircle,
  Clock,
  TrendingUp,
  AlertTriangle,
  MessageSquare,
  ThumbsUp,
  ThumbsDown,
  BarChart3,
  Sparkles,
  Radio
} from "lucide-react";
import { 
  AreaChart, 
  Area, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  PieChart,
  Pie,
  Legend
} from "recharts";

/**
 * Interventions Page - Opik-style Crisis Intervention Analytics
 * 
 * FEATURES:
 * - Real-time WebSocket updates with toast notifications
 * - Intervention effectiveness tracking
 * - Mobile/tablet responsive layout
 */

const INTERVENTION_TYPES = {
  crisis: { color: 'hsl(var(--destructive))', label: 'Crisis', icon: AlertTriangle },
  critical_outreach: { color: 'hsl(var(--destructive))', label: 'Critical Outreach', icon: Shield },
  high_priority_check_in: { color: 'hsl(var(--chart-2))', label: 'High Priority', icon: Activity },
  high_urge: { color: 'hsl(var(--chart-2))', label: 'High Urge', icon: Activity },
  high_urges: { color: 'hsl(var(--chart-2))', label: 'High Urges', icon: Activity },
  declining_mood: { color: 'hsl(var(--chart-3))', label: 'Declining Mood', icon: Heart },
  mood_drop: { color: 'hsl(var(--chart-3))', label: 'Mood Drop', icon: Heart },
  recent_relapse: { color: 'hsl(var(--destructive))', label: 'Recent Relapse', icon: AlertTriangle },
  multiple_relapses: { color: 'hsl(var(--destructive))', label: 'Multiple Relapses', icon: AlertTriangle },
  journal_sentiment_decline: { color: 'hsl(var(--chart-4))', label: 'Sentiment Decline', icon: Heart },
  missed_check_ins: { color: 'hsl(var(--chart-4))', label: 'Missed Check-ins', icon: Clock },
  chat_inactivity: { color: 'hsl(var(--chart-4))', label: 'Chat Inactivity', icon: MessageSquare },
  high_stress: { color: 'hsl(var(--chart-2))', label: 'High Stress', icon: Activity },
  poor_sleep: { color: 'hsl(var(--chart-3))', label: 'Poor Sleep', icon: Clock },
  pattern_alert: { color: 'hsl(var(--chart-4))', label: 'Pattern Alert', icon: TrendingUp },
  proactive_scheduled: { color: 'hsl(var(--primary))', label: 'Proactive Check', icon: Sparkles },
  support: { color: 'hsl(var(--primary))', label: 'Support', icon: MessageSquare },
};

const COLORS = ['hsl(var(--destructive))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))', 'hsl(var(--chart-4))', 'hsl(var(--primary))'];

export default function Interventions() {
  // Enable real-time updates
  useInterventionsRealtime();

  // Totals and the latest 20 from the server: no message or user comes back
  const { data: report, isLoading } = useQuery({
    queryKey: ["admin-interventions-table"],
    queryFn: () => {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      return apiClient.get<AdminInterventionsReport>(`/admin/interventions?tz=${encodeURIComponent(tz)}`);
    },
  });

  const interventions = report?.recent;
  const metrics = report ? calculateInterventionMetrics(report) : null;

  return (
    <div className="p-3 sm:p-4 md:p-6 space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-chart-2/10">
            <Activity className="h-5 w-5 sm:h-6 sm:w-6 text-chart-2" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold">Intervention Analytics</h1>
            <p className="text-muted-foreground text-xs sm:text-sm">Crisis support & effectiveness tracking</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="flex items-center gap-1">
            <Radio className="h-3 w-3 text-green-500 animate-pulse" />
            <span className="text-xs">Live</span>
          </Badge>
          <Badge variant="outline" className="flex items-center gap-1">
            <Shield className="h-3 w-3" />
            <span className="text-xs">Anonymized</span>
          </Badge>
        </div>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-4">
        <MetricCard
          title="Total Interventions"
          value={metrics?.totalInterventions || 0}
          icon={Activity}
          loading={isLoading}
        />
        <MetricCard
          title="Acknowledged"
          value={`${metrics?.acknowledgementRate || 0}%`}
          icon={CheckCircle2}
          loading={isLoading}
          color="text-green-500"
        />
        <MetricCard
          title="Helpful Rate"
          value={`${metrics?.helpfulRate || 0}%`}
          icon={ThumbsUp}
          loading={isLoading}
          color="text-primary"
        />
        <MetricCard
          title="Avg Response"
          value={`${metrics?.avgTimeToAck || 0}m`}
          icon={Clock}
          loading={isLoading}
        />
        <MetricCard
          title="Avg Risk Score"
          value={metrics?.avgRiskScore?.toFixed(1) || '0'}
          icon={AlertTriangle}
          loading={isLoading}
          color="text-orange-500"
        />
      </div>

      {/* Effectiveness Dashboard - UNIQUE OPIK FEATURE */}
      <Card className="border-primary/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            Intervention Effectiveness
          </CardTitle>
          <CardDescription>User feedback on intervention helpfulness - critical for AI improvement</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid md:grid-cols-3 gap-6">
            {/* Helpful vs Not Helpful */}
            <div className="space-y-4">
              <h4 className="font-medium text-sm">Feedback Distribution</h4>
              <div className="flex items-center gap-4">
                <div className="flex-1">
                  <div className="flex justify-between mb-1">
                    <span className="text-sm text-green-500 flex items-center gap-1">
                      <ThumbsUp className="h-3 w-3" /> Helpful
                    </span>
                    <span className="text-sm font-medium">{metrics?.helpfulCount || 0}</span>
                  </div>
                  <Progress value={metrics?.helpfulRate || 0} className="h-2 bg-muted" />
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="flex-1">
                  <div className="flex justify-between mb-1">
                    <span className="text-sm text-red-500 flex items-center gap-1">
                      <ThumbsDown className="h-3 w-3" /> Not Helpful
                    </span>
                    <span className="text-sm font-medium">{metrics?.notHelpfulCount || 0}</span>
                  </div>
                  <Progress value={metrics?.notHelpfulRate || 0} className="h-2 bg-muted" />
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="flex-1">
                  <div className="flex justify-between mb-1">
                    <span className="text-sm text-muted-foreground">No Feedback</span>
                    <span className="text-sm font-medium">{metrics?.noFeedbackCount || 0}</span>
                  </div>
                  <Progress value={metrics?.noFeedbackRate || 0} className="h-2 bg-muted" />
                </div>
              </div>
            </div>

            {/* Acknowledgement Funnel */}
            <div className="space-y-4">
              <h4 className="font-medium text-sm">Acknowledgement Funnel</h4>
              <div className="space-y-2">
                <FunnelStep label="Triggered" count={metrics?.totalInterventions || 0} percentage={100} />
                <FunnelStep label="Acknowledged" count={metrics?.acknowledgedCount || 0} percentage={metrics?.acknowledgementRate || 0} />
                <FunnelStep label="Gave Feedback" count={(metrics?.helpfulCount || 0) + (metrics?.notHelpfulCount || 0)} percentage={metrics?.feedbackRate || 0} />
              </div>
            </div>

            {/* Risk Score Distribution */}
            <div className="space-y-4">
              <h4 className="font-medium text-sm">Risk Score Distribution</h4>
              {isLoading ? (
                <Skeleton className="h-[120px] w-full" />
              ) : (
                <div className="space-y-2">
                  {(metrics?.riskDistribution || []).map((bucket, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <span className="text-xs w-16">{bucket.label}</span>
                      <div className="flex-1 h-4 bg-muted rounded overflow-hidden">
                        <div 
                          className="h-full bg-gradient-to-r from-green-500 via-yellow-500 to-red-500"
                          style={{ width: `${bucket.percentage}%` }}
                        />
                      </div>
                      <span className="text-xs w-8 text-right">{bucket.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Charts Row */}
      <div className="grid md:grid-cols-2 gap-6">
        {/* Interventions Over Time */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5" />
              Interventions Over Time
            </CardTitle>
            <CardDescription>Daily intervention count</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[200px] w-full" />
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <AreaChart data={metrics?.interventionsOverTime || []}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis dataKey="date" className="text-xs" />
                  <YAxis className="text-xs" />
                  <Tooltip 
                    contentStyle={{ 
                      backgroundColor: 'hsl(var(--card))', 
                      border: '1px solid hsl(var(--border))' 
                    }} 
                  />
                  <Area 
                    type="monotone" 
                    dataKey="count" 
                    stroke="hsl(var(--chart-2))" 
                    fill="hsl(var(--chart-2)/0.2)" 
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* Intervention Types */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5" />
              Intervention Types
            </CardTitle>
            <CardDescription>Breakdown by trigger type</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[200px] w-full" />
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie
                    data={metrics?.typeBreakdown || []}
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={80}
                    dataKey="value"
                    nameKey="name"
                    label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                  >
                    {(metrics?.typeBreakdown || []).map((_, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Actions Taken - UNIQUE FEATURE */}
      <Card>
        <CardHeader>
          <CardTitle>Actions Taken After Intervention</CardTitle>
          <CardDescription>What users did after receiving an intervention</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-[200px] w-full" />
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={metrics?.actionsBreakdown || []}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis dataKey="action" className="text-xs" />
                <YAxis className="text-xs" />
                <Tooltip
                  contentStyle={{ 
                    backgroundColor: 'hsl(var(--card))', 
                    border: '1px solid hsl(var(--border))' 
                  }}
                />
                <Bar dataKey="count" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]}>
                  {(metrics?.actionsBreakdown || []).map((_, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Recent Interventions List */}
      <Card>
        <CardHeader>
          <CardTitle>Recent Interventions</CardTitle>
          <CardDescription>Latest crisis support events (anonymized)</CardDescription>
        </CardHeader>
        <CardContent>
          <ScrollArea className="h-[300px]">
            {isLoading ? (
              <div className="space-y-2">
                {[1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-16 w-full" />)}
              </div>
            ) : (
              <div className="space-y-2">
                {(interventions || []).slice(0, 20).map((intervention) => (
                  <div 
                    key={intervention.id}
                    className="p-3 rounded-lg border bg-card"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <Badge variant="outline" className="text-xs capitalize">
                            {intervention.trigger_type?.replace(/_/g, ' ') || 'Unknown'}
                          </Badge>
                          {intervention.risk_score && (
                            <Badge 
                              variant={intervention.risk_score > 7 ? 'destructive' : 'secondary'}
                              className="text-xs"
                            >
                              Risk: {intervention.risk_score}/10
                            </Badge>
                          )}
                          {intervention.was_acknowledged && (
                            <CheckCircle2 className="h-3 w-3 text-green-500" />
                          )}
                          {intervention.was_helpful === true && (
                            <ThumbsUp className="h-3 w-3 text-primary" />
                          )}
                          {intervention.was_helpful === false && (
                            <ThumbsDown className="h-3 w-3 text-red-500" />
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {new Date(intervention.created_at).toLocaleString()}
                        </p>
                      </div>
                      {intervention.action_taken && (
                        <Badge variant="secondary" className="text-xs">
                          {intervention.action_taken}
                        </Badge>
                      )}
                    </div>
                  </div>
                ))}
                {(!interventions || interventions.length === 0) && (
                  <div className="text-center py-8 text-muted-foreground">
                    <Activity className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    <p>No interventions recorded yet</p>
                  </div>
                )}
              </div>
            )}
          </ScrollArea>
        </CardContent>
      </Card>
    </div>
  );
}

// Calculate intervention metrics
interface AdminInterventionsReport {
  total: number;
  acknowledged: number;
  helpful: number;
  not_helpful: number;
  no_feedback: number;
  avg_minutes_to_acknowledge: number;
  avg_risk_score: number;
  risk_distribution: { label: string; count: number }[];
  per_day: { day: string; count: number }[];
  by_type: { name: string; count: number }[];
  by_action: { name: string; count: number }[];
  recent: {
    id: string;
    trigger_type: string;
    risk_score: number | null;
    was_acknowledged: boolean;
    was_helpful: boolean | null;
    action_taken: string | null;
    created_at: string;
  }[];
}

// Shapes the server's totals the way the cards and charts read them
function calculateInterventionMetrics(r: AdminInterventionsReport) {
  const total = r.total;
  const rate = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

  const maxRisk = Math.max(...r.risk_distribution.map((b) => b.count), 1);
  const riskDistribution = r.risk_distribution.map((b) => ({
    label: b.label,
    count: b.count,
    percentage: (b.count / maxRisk) * 100,
  }));

  // `day` is a calendar date in the admin's zone: read it as local noon so it can't shift a day
  const interventionsOverTime = r.per_day.map((d) => ({
    date: new Date(`${d.day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    count: d.count,
  }));

  return {
    totalInterventions: total,
    acknowledgedCount: r.acknowledged,
    acknowledgementRate: rate(r.acknowledged),
    helpfulCount: r.helpful,
    notHelpfulCount: r.not_helpful,
    noFeedbackCount: r.no_feedback,
    helpfulRate: rate(r.helpful),
    notHelpfulRate: rate(r.not_helpful),
    noFeedbackRate: rate(r.no_feedback),
    feedbackRate: rate(r.helpful + r.not_helpful),
    avgTimeToAck: r.avg_minutes_to_acknowledge,
    avgRiskScore: r.avg_risk_score,
    riskDistribution,
    interventionsOverTime,
    typeBreakdown: r.by_type.map((t) => ({ name: t.name.replace(/_/g, ' '), value: t.count })),
    actionsBreakdown: r.by_action.map((a) => ({ action: a.name.replace(/_/g, ' '), count: a.count })),
  };
}

// Metric Card Component
function MetricCard({ 
  title, 
  value, 
  icon: Icon, 
  loading,
  color
}: { 
  title: string; 
  value: string | number; 
  icon: React.ComponentType<{ className?: string }>; 
  loading: boolean;
  color?: string;
}) {
  return (
    <Card>
      <CardContent className="pt-4">
        <div className="flex items-center gap-2 text-muted-foreground mb-2">
          <Icon className={`h-4 w-4 ${color || ''}`} />
          <span className="text-sm">{title}</span>
        </div>
        {loading ? (
          <Skeleton className="h-8 w-20" />
        ) : (
          <p className={`text-2xl font-bold ${color || ''}`}>
            {typeof value === 'number' ? value.toLocaleString() : value}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

// Funnel Step Component
function FunnelStep({ label, count, percentage }: { label: string; count: number; percentage: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="w-20 text-xs">{label}</div>
      <div className="flex-1 h-6 bg-muted rounded overflow-hidden">
        <div 
          className="h-full bg-primary/60 flex items-center justify-end pr-2"
          style={{ width: `${percentage}%` }}
        >
          <span className="text-xs font-medium">{count}</span>
        </div>
      </div>
      <span className="w-10 text-xs text-right">{percentage}%</span>
    </div>
  );
}

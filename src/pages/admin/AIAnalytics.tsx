import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/services/apiClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { useAIAnalyticsRealtime } from "@/hooks/useAdminRealtime";
import { 
  Bot, 
  Clock, 
  Zap,
  TrendingUp,
  DollarSign,
  Activity,
  Sparkles,
  Gauge,
  BarChart3,
  PieChart,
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
  PieChart as RechartsPie,
  Pie,
  Legend
} from "recharts";

/**
 * AI Analytics Page - Opik-style Observability Dashboard
 * 
 * FEATURES:
 * - Real-time WebSocket updates
 * - Latency percentiles (p50, p95, p99)
 * - Token cost estimation with model breakdown
 * - Mobile/tablet responsive layout
 */

// Cost per 1K tokens (approximate) - Updated with all models
const MODEL_COSTS: Record<string, { input: number; output: number }> = {
  // Groq models (very cheap)
  "groq-llama3.3-70b": { input: 0.0007, output: 0.0008 },
  "groq-llama3.1-70b": { input: 0.0007, output: 0.0008 },
  "groq-llama3.1-8b": { input: 0.0001, output: 0.0001 },
  "llama-3.3-70b-versatile": { input: 0.0007, output: 0.0008 },
  // Cerebras (very cheap, fast)
  "cerebras-llama3.3-70b": { input: 0.0006, output: 0.0006 },
  "cerebras-llama3.1-70b": { input: 0.0006, output: 0.0006 },
  // Google Gemini (cheap)
  "gemini-2.5-flash-lite": { input: 0.0001, output: 0.0004 },
  "gemini-2.0-flash": { input: 0.0001, output: 0.0004 },
  // Regional models
  "sealion-v4-27b": { input: 0.0012, output: 0.0012 },
  "sarvam-m-24b": { input: 0.0015, output: 0.0015 },
  // Fallback
  "fallback-static": { input: 0, output: 0 },
  default: { input: 0.001, output: 0.002 },
};

const COLORS = ['hsl(var(--primary))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))', 'hsl(var(--chart-4))', 'hsl(var(--chart-5))'];

export default function AIAnalytics() {
  // Enable real-time updates
  useAIAnalyticsRealtime();

  // Totals and breakdowns over every call, worked out on the server
  const { data: analytics, isLoading } = useQuery({
    queryKey: ["admin-ai-analytics-full"],
    queryFn: () => apiClient.get<AdminAIAnalytics>("/admin/ai/analytics"),
  });

  const metrics = analytics ? calculateMetrics(analytics) : null;

  return (
    <div className="p-3 sm:p-4 md:p-6 space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-primary/10">
            <Bot className="h-5 w-5 sm:h-6 sm:w-6 text-primary" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold">AI Analytics</h1>
            <p className="text-muted-foreground text-xs sm:text-sm">Opik-style observability metrics</p>
          </div>
        </div>
        <Badge variant="outline" className="flex items-center gap-1 w-fit">
          <Radio className="h-3 w-3 text-green-500 animate-pulse" />
          <span className="text-xs sm:text-sm">Live</span>
        </Badge>
      </div>

      {/* Key Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4">
        <MetricCard
          title="Total Calls"
          value={metrics?.totalCalls || 0}
          icon={Activity}
          loading={isLoading}
          trend={metrics?.callsTrend}
        />
        <MetricCard
          title="Avg Latency"
          value={`${metrics?.avgLatency || 0}ms`}
          icon={Clock}
          loading={isLoading}
          subtitle="p50"
        />
        <MetricCard
          title="Throughput"
          value={`${metrics?.throughputPerHour || 0}/hr`}
          icon={Zap}
          loading={isLoading}
        />
        <MetricCard
          title="Est. Cost"
          value={`$${metrics?.estimatedCost?.toFixed(4) || '0.00'}`}
          icon={DollarSign}
          loading={isLoading}
          subtitle="This period"
        />
      </div>

      {/* Latency Percentiles */}
      <Card>
        <CardHeader className="pb-2 sm:pb-6">
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Gauge className="h-4 w-4 sm:h-5 sm:w-5" />
            Latency Percentiles
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">Response time distribution (p50, p95, p99)</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-4">
              {[1, 2, 3].map(i => <Skeleton key={i} className="h-8 w-full" />)}
            </div>
          ) : (
            <div className="space-y-3 sm:space-y-4">
              <PercentileBar label="p50 (Median)" value={metrics?.p50 || 0} max={metrics?.p99 || 1000} color="bg-primary" />
              <PercentileBar label="p95" value={metrics?.p95 || 0} max={metrics?.p99 || 1000} color="bg-chart-2" />
              <PercentileBar label="p99 (Tail)" value={metrics?.p99 || 0} max={metrics?.p99 || 1000} color="bg-destructive" />
              <div className="flex justify-between text-xs text-muted-foreground mt-2">
                <span>0ms</span>
                <span>{Math.round((metrics?.p99 || 1000) / 2)}ms</span>
                <span>{metrics?.p99 || 1000}ms</span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        {/* Calls Over Time */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5" />
              AI Calls Over Time
            </CardTitle>
            <CardDescription>Hourly request volume</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[200px] w-full" />
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <AreaChart data={metrics?.callsOverTime || []}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis dataKey="hour" className="text-xs" />
                  <YAxis className="text-xs" />
                  <Tooltip 
                    contentStyle={{ 
                      backgroundColor: 'hsl(var(--card))', 
                      border: '1px solid hsl(var(--border))' 
                    }} 
                  />
                  <Area 
                    type="monotone" 
                    dataKey="calls" 
                    stroke="hsl(var(--primary))" 
                    fill="hsl(var(--primary)/0.2)" 
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* Function Breakdown */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <PieChart className="h-5 w-5" />
              Calls by Function
            </CardTitle>
            <CardDescription>Distribution of AI calls</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[200px] w-full" />
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <RechartsPie>
                  <Pie
                    data={metrics?.functionBreakdown || []}
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={80}
                    dataKey="value"
                    nameKey="name"
                    label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                  >
                    {(metrics?.functionBreakdown || []).map((_, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </RechartsPie>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Tool Usage Analytics - OPIK FEATURE */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5" />
            Tool Usage Analytics
          </CardTitle>
          <CardDescription>AI tool calls breakdown with performance metrics</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-[250px] w-full" />
          ) : (
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={metrics?.toolUsageData || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis type="number" className="text-xs" />
                <YAxis dataKey="tool" type="category" width={150} className="text-xs" />
                <Tooltip
                  contentStyle={{ 
                    backgroundColor: 'hsl(var(--card))', 
                    border: '1px solid hsl(var(--border))' 
                  }}
                />
                <Bar dataKey="count" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Model Performance Comparison - UNIQUE */}
      <Card>
        <CardHeader>
          <CardTitle>Model Performance Comparison</CardTitle>
          <CardDescription>Latency and cost efficiency by model</CardDescription>
        </CardHeader>
        <CardContent>
          <ScrollArea className="h-[200px]">
            {isLoading ? (
              <div className="space-y-2">
                {[1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}
              </div>
            ) : (
              <div className="space-y-3">
                {(metrics?.modelPerformance || []).map((model, i) => (
                  <div key={i} className="flex items-center justify-between p-3 rounded-lg bg-muted/30">
                    <div className="flex items-center gap-3">
                      <div className={`w-2 h-2 rounded-full`} style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                      <div>
                        <p className="font-mono text-sm">{model.name}</p>
                        <p className="text-xs text-muted-foreground">{model.calls} calls</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-medium">{model.avgLatency}ms avg</p>
                      <p className="text-xs text-muted-foreground">${model.cost.toFixed(4)} est.</p>
                    </div>
                  </div>
                ))}
                {(!metrics?.modelPerformance || metrics.modelPerformance.length === 0) && (
                  <p className="text-center text-muted-foreground py-4">No model data available</p>
                )}
              </div>
            )}
          </ScrollArea>
        </CardContent>
      </Card>

      {/* Token Usage */}
      <div className="grid md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Token Consumption</CardTitle>
            <CardDescription>Input vs Output tokens</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex justify-between items-center">
              <span className="text-sm">Input Tokens</span>
              <span className="font-mono text-lg">{metrics?.totalInputTokens?.toLocaleString() || 0}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm">Output Tokens</span>
              <span className="font-mono text-lg">{metrics?.totalOutputTokens?.toLocaleString() || 0}</span>
            </div>
            <div className="pt-2 border-t">
              <div className="flex justify-between items-center">
                <span className="text-sm font-medium">Total Tokens</span>
                <span className="font-mono text-xl text-primary">
                  {((metrics?.totalInputTokens || 0) + (metrics?.totalOutputTokens || 0)).toLocaleString()}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Cost Breakdown</CardTitle>
            <CardDescription>Estimated costs by category</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex justify-between items-center">
              <span className="text-sm">Input Cost</span>
              <span className="font-mono">${metrics?.inputCost?.toFixed(4) || '0.0000'}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm">Output Cost</span>
              <span className="font-mono">${metrics?.outputCost?.toFixed(4) || '0.0000'}</span>
            </div>
            <div className="pt-2 border-t">
              <div className="flex justify-between items-center">
                <span className="text-sm font-medium">Total Estimated</span>
                <span className="font-mono text-xl text-primary">${metrics?.estimatedCost?.toFixed(4) || '0.0000'}</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// Helper function to calculate all metrics
interface AdminAIAnalytics {
  total_calls: number;
  avg_latency_ms: number;
  p50_ms: number;
  p95_ms: number;
  p99_ms: number;
  calls_by_hour: { start: string; calls: number }[];
  calls_last_hour: number;
  calls_last_12h: number;
  calls_previous_12h: number;
  functions: { name: string; count: number }[];
  tools: { name: string; count: number }[];
  models: { model: string; calls: number; avg_latency_ms: number; tokens: number }[];
  input_tokens: number;
  output_tokens: number;
}

// Shapes the API's totals the way the charts read them; costs stay estimates here
function calculateMetrics(a: AdminAIAnalytics) {
  if (!a.total_calls) return null;

  const callsOverTime = a.calls_by_hour.map((h) => ({
    hour: new Date(h.start).getHours().toString().padStart(2, '0') + ':00',
    calls: h.calls,
  }));

  const functionBreakdown = a.functions.map((f) => ({ name: f.name.replace(/-/g, ' '), value: f.count }));
  const toolUsageData = a.tools.map((t) => ({ tool: t.name, count: t.count }));

  const modelPerformance = a.models.map((m) => {
    const costs = MODEL_COSTS[m.model as keyof typeof MODEL_COSTS] || MODEL_COSTS.default;
    return {
      name: m.model,
      calls: m.calls,
      avgLatency: m.avg_latency_ms,
      cost: (m.tokens / 1000) * ((costs.input + costs.output) / 2),
    };
  });

  const inputCost = (a.input_tokens / 1000) * MODEL_COSTS.default.input;
  const outputCost = (a.output_tokens / 1000) * MODEL_COSTS.default.output;

  // Trend: the last 12 h against the 12 h before
  const prev = a.calls_previous_12h;
  const callsTrend = prev > 0 ? Math.round(((a.calls_last_12h - prev) / prev) * 100) : 0;

  return {
    totalCalls: a.total_calls,
    avgLatency: a.avg_latency_ms,
    p50: a.p50_ms,
    p95: a.p95_ms,
    p99: a.p99_ms,
    callsOverTime,
    throughputPerHour: a.calls_last_hour,
    functionBreakdown,
    toolUsageData,
    modelPerformance,
    totalInputTokens: a.input_tokens,
    totalOutputTokens: a.output_tokens,
    inputCost,
    outputCost,
    estimatedCost: inputCost + outputCost,
    callsTrend,
  };
}

// Metric Card Component
function MetricCard({ 
  title, 
  value, 
  icon: Icon, 
  loading, 
  trend,
  subtitle 
}: { 
  title: string; 
  value: string | number; 
  icon: React.ComponentType<{ className?: string }>; 
  loading: boolean;
  trend?: number;
  subtitle?: string;
}) {
  return (
    <Card>
      <CardContent className="pt-4">
        <div className="flex items-center gap-2 text-muted-foreground mb-2">
          <Icon className="h-4 w-4" />
          <span className="text-sm">{title}</span>
        </div>
        {loading ? (
          <Skeleton className="h-8 w-24" />
        ) : (
          <div className="flex items-baseline gap-2">
            <p className="text-2xl font-bold">{typeof value === 'number' ? value.toLocaleString() : value}</p>
            {trend !== undefined && trend !== 0 && (
              <span className={`text-xs ${trend > 0 ? 'text-green-500' : 'text-red-500'}`}>
                {trend > 0 ? '+' : ''}{trend}%
              </span>
            )}
          </div>
        )}
        {subtitle && <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>}
      </CardContent>
    </Card>
  );
}

// Percentile Bar Component
function PercentileBar({ 
  label, 
  value, 
  max, 
  color 
}: { 
  label: string; 
  value: number; 
  max: number; 
  color: string;
}) {
  const percentage = max > 0 ? (value / max) * 100 : 0;
  
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono font-medium">{value}ms</span>
      </div>
      <div className="h-3 bg-muted rounded-full overflow-hidden">
        <div 
          className={`h-full ${color} rounded-full transition-all duration-500`}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}

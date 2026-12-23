import { useLanguage } from "@/contexts/LanguageContext";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/services/apiClient";
import { listCopingActivities } from "@guru/shared/api/recoveryService";
import { auth } from "@guru/shared/api/authService";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import AICapabilitiesBadge from "@/components/AICapabilitiesBadge";
import { PageHeader } from "@/components/layout/PageHeader";
import { MetricCard } from "@/components/blocks/MetricCard";
import { Section } from "@/components/blocks/Section";
import { RankedBars } from "@/components/blocks/RankedBars";
import { SegmentedIndicator } from "@/components/blocks/SegmentedIndicator";
import { segmentedItem, segmentedList } from "@/lib/segmented";
import { cn } from "@/lib/utils";
import {
  Brain,
  Clock,
  CheckCircle2,
  TrendingUp,
  Sparkles,
  MessageCircle,
  Heart,
  Bot,
  Wrench,
  Eye,
  Shield,
  Activity,
  AlertTriangle,
  Globe,
  ArrowRight,
  Languages,
  Target,
  NotebookPen,
  LifeBuoy,
} from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// The capabilities view (behind the "AI Capabilities" badge) describes the
// coach as it runs today: the tools in backend/app/services/ai/tools, the
// chains in backend/app/core/config.py. Keep them in step when either changes.

// The coach's 25 tools, in groups of 7 or fewer.
const TOOL_CATEGORIES = {
  records: {
    title: "Your records",
    description: "Reads what you've logged",
    icon: Eye,
    tools: [
      { name: "get_user_progress", description: "Days sober, streaks, level and XP" },
      { name: "get_recent_moods", description: "Check-ins from the last 7 days" },
      { name: "get_active_goals", description: "Active goals and their progress" },
      { name: "get_recent_journal_entries", description: "Recent entries, excerpts and sentiment" },
      { name: "get_biometric_data", description: "Heart rate, sleep and steps from the last 7 days" },
      { name: "get_conversation_context", description: "Summaries of earlier conversations" },
    ],
  },
  patterns: {
    title: "Patterns",
    description: "Finds trends across the records",
    icon: TrendingUp,
    tools: [
      { name: "analyze_mood_trend", description: "Mood trend over 7 to 30 days, and the hardest weekdays" },
      { name: "fetch_wearable_insights", description: "Sleep, steps and stress against moods and urges" },
      { name: "summarize_weekly_progress", description: "The last 7 days in one summary" },
      { name: "generate_relapse_prevention_plan", description: "A plan from triggers, past relapses and coping that helped" },
    ],
  },
  goals: {
    title: "Goals",
    description: "Changes goals and reminders, once you've said what",
    icon: Target,
    tools: [
      { name: "create_goal", description: "Create a recovery goal" },
      { name: "update_goal", description: "Change a goal's title, description or target" },
      { name: "complete_goal", description: "Mark a goal as achieved" },
      { name: "delete_goal", description: "Delete a goal, once you confirm" },
      { name: "schedule_reminder", description: "Set a reminder" },
    ],
  },
  entries: {
    title: "Entries",
    description: "Logs check-ins, journal entries and coping",
    icon: NotebookPen,
    tools: [
      { name: "create_check_in", description: "Log a mood check-in" },
      { name: "create_journal_entry", description: "Save a journal entry in your words" },
      { name: "edit_journal_entry", description: "Change an entry's title or text" },
      { name: "delete_journal_entry", description: "Delete an entry, once you confirm" },
      { name: "log_coping_activity", description: "Log a coping activity and whether it helped" },
    ],
  },
  support: {
    title: "Support",
    description: "Helps through a hard moment",
    icon: LifeBuoy,
    tools: [
      { name: "suggest_coping_activity", description: "Coping ideas for the current stress level" },
      { name: "create_action_plan", description: "A step-by-step plan for a goal" },
      { name: "escalate_crisis", description: "Crisis lines and resources, straight away" },
      { name: "log_intervention", description: "Notes that the coach helped you through a hard moment" },
      { name: "get_community_support_matches", description: "Members on a similar journey, by pseudonym" },
    ],
  },
} as const;

type ToolCategory = keyof typeof TOOL_CATEGORIES;
const TOOL_TOTAL = Object.values(TOOL_CATEGORIES).reduce((sum, c) => sum + c.tools.length, 0);

// How many tools each route offers (tools_for in tools/registry.py).
const ROUTES = ["Data (9)", "Action (13)", "Support (5)", "Chat (0)"];

const MODEL_ROSTER = [
  { name: "GPT-OSS 20B on Groq", role: "Router, English chat and journal analysis", languages: "All" },
  { name: "GPT-OSS 120B on Groq", role: "English tools, and the regional tools fallback", languages: "All" },
  { name: "Qwen SEA-LION v4.5 27B", role: "Malay and Tamil, tools and chat", languages: "Malay, Tamil" },
  { name: "Gemma SEA-LION v4 27B", role: "Malay and Tamil chat fallback", languages: "Malay, Tamil" },
  { name: "Gemini 3.5 Flash Lite", role: "Generated content, and the last fallback everywhere", languages: "All" },
  { name: "GPT-OSS Safeguard 20B on Groq", role: "Community post moderation", languages: "All" },
  { name: "Whisper Large v3 Turbo on Groq", role: "Voice notes to text", languages: "All" },
];

const FALLBACK_CHAINS = [
  { lang: "English", tools: ["GPT-OSS 120B", "GPT-OSS 20B", "Gemini"], chat: ["GPT-OSS 20B", "Gemini"] },
  { lang: "Malay and Tamil", tools: ["Qwen SEA-LION", "GPT-OSS 120B", "Gemini"], chat: ["Qwen SEA-LION", "Gemma SEA-LION", "Gemini"] },
];

const AGENT_FEATURES = [
  { title: "Picks its own tools", description: "Decides which tools a question needs; no fixed script", icon: Brain },
  { title: "Several steps", description: "Up to 4 rounds of tool calls before it answers", icon: TrendingUp },
  { title: "Spots patterns", description: "Mood trends, risky weekdays and milestones coming up", icon: Sparkles },
  { title: "Crisis detection", description: "Checks every message and adds crisis lines straight away", icon: Shield },
  { title: "Asks before changing", description: "Asks before deleting, and before saving words that aren't yours", icon: CheckCircle2 },
  { title: "Reaches out", description: "A scheduled check looks for risk signals and sends a check-in", icon: Heart },
];

const SAFETY = [
  { title: "Crisis detection", desc: "English, Malay and Tamil phrases, with crisis lines under the reply" },
  { title: "Confirmation", desc: "Deletes, and goals or entries not in your own words, wait for your yes" },
  { title: "Every call logged", desc: "Model, tools and timing are recorded for this page and the admin" },
  { title: "Medical boundaries", desc: "Never diagnoses; points to professional help" },
];

// GET /ai/activity: only the signed-in user's rows, technical fields only
type ToolCall = string | { name?: string; tool?: string };
interface AIActivity {
  calls: {
    id: string;
    function_name: string;
    tools_called: ToolCall[] | null;
    response_time_ms: number | null;
    error_message: string | null;
    created_at: string;
  }[];
  check_ins: { id: string; trigger_type: string; message: string; created_at: string }[];
  calls_this_week: number;
  calls_last_week: number;
  chat_messages_this_week: number;
}

const toolName = (tool: ToolCall) =>
  typeof tool === "string" ? tool : tool?.name ?? tool?.tool ?? "unknown";

const titleCase = (name: string) => name.replace(/[-_]/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());

/** 850 ms, or 1.2 s from a second up. */
const duration = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

function Chain({ label, models, outline }: { label: string; models: readonly string[]; outline?: boolean }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <ol className="flex flex-wrap items-center gap-1">
        {models.map((m, i) => (
          <li key={m} className="flex items-center gap-1">
            <Badge variant={outline ? "outline" : "secondary"} className="px-1.5 py-0 text-xs font-normal">
              {m}
            </Badge>
            {i < models.length - 1 && <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="then" />}
          </li>
        ))}
      </ol>
    </div>
  );
}

const AIObservability = () => {
  const { t } = useLanguage();
  // Easter egg: show AI capabilities when the badge is clicked
  const [showCapabilities, setShowCapabilities] = useState(false);
  const [toolTab, setToolTab] = useState<ToolCategory>("records");

  // The user's own last 50 AI calls, the coach's check-ins and weekly counts, in one request
  const { data: aiActivity, isLoading } = useQuery({
    queryKey: ["ai-activity"],
    queryFn: () => apiClient.get<AIActivity>("/ai/activity"),
  });
  const logs = aiActivity?.calls ?? [];
  const interventions = aiActivity?.check_ins ?? [];

  // Coping effectiveness
  const { data: copingData } = useQuery({
    queryKey: ["coping-effectiveness"],
    queryFn: async () => {
      const { data: { user } } = await auth.getUser();
      if (!user) return null;
      const activities = await listCopingActivities({ limit: 5 }).catch(() => null);
      return activities || [];
    },
  });

  const totalCalls = logs.length;
  const timed = logs.filter((l) => l.response_time_ms != null);
  const avgResponseTime = timed.length ? timed.reduce((acc, l) => acc + (l.response_time_ms ?? 0), 0) / timed.length : null;
  const errorCount = logs.filter((l) => l.error_message).length;
  const successRate = totalCalls > 0 ? Math.round(((totalCalls - errorCount) / totalCalls) * 100) : null;
  const callsWithTools = logs.filter((l) => Array.isArray(l.tools_called) && l.tools_called.length > 0).length;
  const autonomyRate = totalCalls > 0 ? Math.round((callsWithTools / totalCalls) * 100) : null;
  const weeklyChange = aiActivity ? aiActivity.calls_this_week - aiActivity.calls_last_week : 0;
  const recentCaption = totalCalls > 0 ? `Your last ${totalCalls} calls` : undefined;

  const weekLine = !aiActivity
    ? null
    : aiActivity.calls_this_week === 0
      ? "Start chatting with your AI coach to get personalised insights."
      : `This week you used AI support ${aiActivity.calls_this_week} times. ${
          weeklyChange > 0
            ? `That's ${weeklyChange} more than last week.`
            : weeklyChange < 0
              ? "That's less than last week, which can be a sign of growing confidence."
              : "The same as last week; steady use helps."
        }`;

  // Features used, most first
  const functionCounts: Record<string, number> = {};
  logs.forEach((log) => {
    functionCounts[log.function_name] = (functionCounts[log.function_name] || 0) + 1;
  });
  const functionItems = Object.entries(functionCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, value]) => ({ name: titleCase(name), value }));

  // Response times of the last 10 calls, oldest first
  const responseTimeData = timed
    .slice(0, 10)
    .reverse()
    .map((log, index) => ({ call: index + 1, ms: log.response_time_ms ?? 0, at: log.created_at }));

  // Tool usage for the capabilities view
  const toolCounts: Record<string, number> = {};
  logs.forEach((log) => {
    const tools = Array.isArray(log.tools_called) ? log.tools_called : [];
    tools.forEach((tool) => {
      const name = toolName(tool);
      toolCounts[name] = (toolCounts[name] || 0) + 1;
    });
  });
  const toolUsageItems = Object.entries(toolCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7)
    .map(([name, value]) => ({ name: titleCase(name), value }));

  const copingItems = (copingData ?? []).map((a) => ({ name: a.activity_name, value: a.times_used }));

  return (
    <div className="flex-1 flex flex-col min-h-full">
      <PageHeader
        title={t("nav.aiInsights")}
        subtitle={t("hint.aiInsights")}
        actions={<AICapabilitiesBadge onClick={() => setShowCapabilities(!showCapabilities)} />}
      />

      <div className="flex-1 p-4 lg:p-6 overflow-auto">
        <div className="max-w-5xl mx-auto space-y-6">
          {/* Easter egg: what the coach can do */}
          {showCapabilities && (
            <div className="space-y-6 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-4 motion-safe:duration-500">
              <Card className="overflow-hidden border-brand/30 bg-linear-to-br from-brand/15 via-brand/5 to-transparent">
                <CardContent className="py-6 sm:py-8">
                  <div className="flex flex-col items-start gap-5 md:flex-row">
                    <div className="rounded-2xl bg-primary p-4 shadow-lg">
                      <Bot className="h-10 w-10 text-primary-foreground" aria-hidden />
                    </div>
                    <div className="flex-1">
                      <h2 className="mb-2 text-2xl font-bold md:text-3xl">An AI recovery coach that uses tools</h2>
                      <p className="mb-4 max-w-2xl text-muted-foreground">
                        A fast model routes each message, then the language picks the chain: English on Groq, Malay and Tamil on
                        SEA-LION, with Gemini as the last fallback for both.
                      </p>
                      <ul className="flex flex-wrap gap-2">
                        {[
                          { icon: Brain, text: `${MODEL_ROSTER.length} models` },
                          { icon: Languages, text: "3 languages" },
                          { icon: Wrench, text: `${TOOL_TOTAL} tools` },
                          { icon: Shield, text: "Crisis detection" },
                          { icon: Eye, text: "Every call logged" },
                        ].map(({ icon: Icon, text }) => (
                          <li key={text}>
                            <Badge variant="secondary" className="text-xs">
                              <Icon className="mr-1 h-3 w-3" aria-hidden />
                              {text}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Section title="How it works" description="Six things the coach does on its own.">
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {AGENT_FEATURES.map((feature) => (
                    <li key={feature.title} className="flex items-start gap-3 rounded-lg bg-muted/40 p-3">
                      <span className="rounded-lg bg-accent p-2">
                        <feature.icon className="h-4 w-4 text-brand" aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{feature.title}</span>
                        <span className="block text-xs text-muted-foreground">{feature.description}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </Section>

              <Section
                title={`Tools (${TOOL_TOTAL})`}
                description="Pick a group to see its tools and how often the coach used each in your last calls."
              >
                <Tabs value={toolTab} onValueChange={(v) => setToolTab(v as ToolCategory)} className="space-y-4">
                  <TabsList className={cn(segmentedList, "h-auto grid-cols-5")}>
                    <SegmentedIndicator active={toolTab} />
                    {(Object.entries(TOOL_CATEGORIES) as [ToolCategory, (typeof TOOL_CATEGORIES)[ToolCategory]][]).map(
                      ([key, category]) => (
                        <TabsTrigger key={key} value={key} className={segmentedItem}>
                          <category.icon className="h-4 w-4 shrink-0" aria-hidden />
                          <span className="min-w-0 break-words">{category.title}</span>
                        </TabsTrigger>
                      ),
                    )}
                  </TabsList>
                  <TabsContent value={toolTab} className="mt-0 space-y-3">
                    <p className="text-sm text-muted-foreground">{TOOL_CATEGORIES[toolTab].description}.</p>
                    <ul className="grid gap-2">
                      {TOOL_CATEGORIES[toolTab].tools.map((tool) => (
                        <li key={tool.name} className="flex items-center justify-between gap-3 rounded-lg bg-muted/40 p-3">
                          <span className="min-w-0">
                            <code className="rounded bg-background px-2 py-0.5 font-mono text-xs">{tool.name}</code>
                            <span className="mt-1 block text-xs text-muted-foreground sm:ml-2 sm:mt-0 sm:inline">{tool.description}</span>
                          </span>
                          {toolCounts[tool.name] ? (
                            <Badge variant="secondary" className="shrink-0 text-xs tabular-nums">
                              {toolCounts[tool.name]}× used
                            </Badge>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </TabsContent>
                </Tabs>
              </Section>

              <Section title="Tools you've used" description="How often each tool ran in your last calls, most used first.">
                <RankedBars items={toolUsageItems} shares emptyText="The coach hasn't used a tool for you yet." />
              </Section>

              <Section title="Routing" description="Every message goes through these steps; each chain moves on when a model is slow or fails.">
                <div className="space-y-6">
                  <ol className="flex flex-col items-center gap-3">
                    <li className="flex flex-col items-center text-center">
                      <span className="rounded-xl bg-accent p-3">
                        <MessageCircle className="h-5 w-5 text-brand" aria-hidden />
                      </span>
                      <span className="mt-1 text-sm font-medium">Your message</span>
                    </li>
                    <ArrowRight className="h-4 w-4 rotate-90 text-muted-foreground" aria-hidden />
                    <li className="w-full max-w-md rounded-xl border-2 border-brand/30 bg-brand/5 p-4 text-center">
                      <p className="flex items-center justify-center gap-2 font-semibold">
                        <Brain className="h-5 w-5 text-brand" aria-hidden />
                        Intent router
                      </p>
                      <p className="text-xs text-muted-foreground">GPT-OSS 20B on Groq, or keywords when they're clear</p>
                      <ul className="mt-2 flex flex-wrap justify-center gap-1.5">
                        {ROUTES.map((route) => (
                          <li key={route}>
                            <Badge variant="outline" className="text-xs font-normal">
                              {route}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    </li>
                    <ArrowRight className="h-4 w-4 rotate-90 text-muted-foreground" aria-hidden />
                    <li className="w-full max-w-md rounded-xl border-2 border-border bg-muted/30 p-4 text-center">
                      <p className="flex items-center justify-center gap-2 font-semibold">
                        <Languages className="h-5 w-5 text-brand" aria-hidden />
                        Language
                      </p>
                      <p className="text-xs text-muted-foreground">Profile setting, then Tamil script, then Malay or Tamil words</p>
                    </li>
                    <ArrowRight className="h-4 w-4 rotate-90 text-muted-foreground" aria-hidden />
                    <li className="grid w-full gap-3 md:grid-cols-2">
                      {FALLBACK_CHAINS.map((chain) => (
                        <div key={chain.lang} className="space-y-3 rounded-xl border bg-card p-3">
                          <p className="flex items-center justify-center gap-2 text-sm font-semibold">
                            <Globe className="h-4 w-4 text-muted-foreground" aria-hidden />
                            {chain.lang}
                          </p>
                          <Chain label="With tools" models={chain.tools} />
                          <Chain label="Chat" models={chain.chat} outline />
                        </div>
                      ))}
                    </li>
                  </ol>

                  <div>
                    <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                      <Bot className="h-4 w-4 text-brand" aria-hidden />
                      Models
                    </h3>
                    <ul className="grid gap-2">
                      {MODEL_ROSTER.map((model) => (
                        <li key={model.name} className="flex items-center justify-between gap-3 rounded-lg bg-muted/40 p-3">
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium">{model.name}</span>
                            <span className="block text-xs text-muted-foreground">{model.role}</span>
                          </span>
                          <Badge variant="outline" className="shrink-0 text-xs font-normal">
                            {model.languages}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </Section>

              <Section title="Safety" className="border-warning/40 bg-warning/5">
                <ul className="grid gap-4 sm:grid-cols-2">
                  {SAFETY.map((item) => (
                    <li key={item.title} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
                      <span>
                        <span className="block text-sm font-medium">{item.title}</span>
                        <span className="block text-xs text-muted-foreground">{item.desc}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </Section>

              <Button variant="outline" onClick={() => setShowCapabilities(false)} className="w-full">
                Hide AI capabilities
              </Button>
            </div>
          )}

          {/* This week */}
          {weekLine && (
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
              {weekLine}
            </p>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <MetricCard
              icon={Brain}
              label="AI calls this week"
              value={aiActivity?.calls_this_week.toLocaleString()}
              caption={aiActivity ? `Last week: ${aiActivity.calls_last_week.toLocaleString()}` : undefined}
              loading={isLoading}
            />
            <MetricCard
              icon={MessageCircle}
              label="Chat messages this week"
              value={aiActivity?.chat_messages_this_week.toLocaleString()}
              loading={isLoading}
              tone="coral"
            />
            <MetricCard
              icon={Clock}
              label="Average response"
              value={avgResponseTime != null ? duration(avgResponseTime) : undefined}
              caption={recentCaption}
              empty={{ message: "No calls yet" }}
              loading={isLoading}
              tone="blue"
            />
            <MetricCard
              icon={CheckCircle2}
              label="Answered without an error"
              value={successRate != null ? `${successRate}%` : undefined}
              caption={recentCaption}
              empty={{ message: "No calls yet" }}
              loading={isLoading}
              tone="green"
            />
            <MetricCard
              icon={Wrench}
              label="Used a tool"
              value={autonomyRate != null ? `${autonomyRate}%` : undefined}
              caption={recentCaption}
              empty={{ message: "No calls yet" }}
              loading={isLoading}
              tone="violet"
            />
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <Section title="Response time" description="Your last 10 AI calls, oldest on the left.">
              {responseTimeData.length > 1 ? (
                <ResponsiveContainer width="100%" height={192}>
                  <LineChart data={responseTimeData} margin={{ top: 4, right: 8, bottom: 0, left: -8 }}>
                    <CartesianGrid vertical={false} className="stroke-border" strokeDasharray="3 3" />
                    <XAxis dataKey="call" tick={{ fontSize: 11 }} className="text-muted-foreground" />
                    <YAxis tick={{ fontSize: 11 }} className="text-muted-foreground" width={44} tickFormatter={(v: number) => `${(v / 1000).toFixed(1)} s`} />
                    <Tooltip
                      cursor={{ stroke: "hsl(var(--border))" }}
                      contentStyle={{ backgroundColor: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                      labelFormatter={(_, payload) => {
                        const at = payload?.[0]?.payload?.at as string | undefined;
                        return at ? format(new Date(at), "MMM d, h:mm a") : "";
                      }}
                      formatter={(value: number) => [duration(value), "Response"]}
                    />
                    <Line type="monotone" dataKey="ms" stroke="hsl(var(--brand))" strokeWidth={2} dot={{ r: 4, fill: "hsl(var(--brand))", strokeWidth: 0 }} activeDot={{ r: 5 }} />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {isLoading ? "Loading…" : "Shows up after your second AI call."}
                </p>
              )}
            </Section>

            <Section title="Features you use" description="Which AI features your last calls came from, most used first.">
              <RankedBars items={functionItems} emptyText={isLoading ? "Loading…" : "No AI calls yet."} />
            </Section>
          </div>

          {copingItems.length > 0 && (
            <Section title="Your top coping strategies" description="The activities you've logged most often.">
              <RankedBars items={copingItems} format={(v) => `${v.toLocaleString()}×`} />
            </Section>
          )}

          <Section title="Recent AI activity" description="Your last 5 calls to the AI.">
            {isLoading ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>
            ) : logs.length === 0 ? (
              <div className="py-6 text-center text-muted-foreground">
                <Brain className="mx-auto mb-3 h-10 w-10 opacity-30" aria-hidden />
                <p className="text-sm">No AI activity yet</p>
                <p className="mt-1 text-xs">Start chatting with your AI coach.</p>
              </div>
            ) : (
              <ul className="space-y-2">
                {logs.slice(0, 5).map((log) => (
                  <li key={log.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-muted/40 p-3">
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      {log.error_message ? (
                        <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" aria-label="Failed" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-label="Answered" />
                      )}
                      <span className="truncate text-sm font-medium">{titleCase(log.function_name)}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground tabular-nums">
                      {log.response_time_ms != null && <span>{duration(log.response_time_ms)}</span>}
                      <span>{formatDistanceToNow(new Date(log.created_at), { addSuffix: true })}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {interventions.length > 0 && (
            <Section title="Check-ins from your coach" description="The last times your AI coach reached out.">
              <ul className="space-y-2">
                {interventions.slice(0, 3).map((intervention) => (
                  <li key={intervention.id} className="rounded-lg border border-warning/30 bg-warning/5 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="line-clamp-2 text-sm">{intervention.message}</p>
                      <Badge variant="outline" className="shrink-0 text-xs font-normal">
                        {titleCase(intervention.trigger_type)}
                      </Badge>
                    </div>
                    <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                      <Activity className="h-3 w-3" aria-hidden />
                      {format(new Date(intervention.created_at), "MMM d, h:mm a")}
                    </p>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {!showCapabilities && (
            <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              Tip: the "AI Capabilities" badge at the top shows what the coach can do.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default AIObservability;

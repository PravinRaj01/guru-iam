// Coping tools in three tabs (#127): Breathe and meditate, Strategies for
// you, Affirmations. Each tool says how long it takes; ?tab= links to a tab.
import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router";
import { Book, ChevronLeft, ChevronRight, Clock, Footprints, Lightbulb, Music, Phone, Play, Sparkles, StopCircle, Wind, type LucideIcon } from "lucide-react";
import { SegmentedIndicator } from "@/components/blocks/SegmentedIndicator";
import { Section } from "@/components/blocks/Section";
import { DoneToday } from "@/components/coping/DoneToday";
import { GuidedMeditations } from "@/components/coping/GuidedMeditations";
import { PersonalizedStrategies } from "@/components/coping/PersonalizedStrategies";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLanguage } from "@/contexts/LanguageContext";
import { useCopingToday } from "@/hooks/useCopingToday";
import { fill, type TranslationKey } from "@guru/shared/i18n";
import { segmentedItem, segmentedList } from "@/lib/segmented";
import { cn } from "@/lib/utils";

type CopingTab = "breathe" | "strategies" | "affirmations";
const TABS: { value: CopingTab; labelKey: TranslationKey; icon: LucideIcon }[] = [
  { value: "breathe", labelKey: "coping.tab.breathe", icon: Wind },
  { value: "strategies", labelKey: "coping.tab.strategies", icon: Lightbulb },
  { value: "affirmations", labelKey: "coping.tab.affirmations", icon: Sparkles },
];

/** Tints for the affirmation tiles and quick tools, from the theme tokens. */
const TINTS = [
  "border-warning/30 bg-warning/10",
  "border-chart-4/30 bg-chart-4/10",
  "border-chart-5/30 bg-chart-5/10",
  "border-chart-3/30 bg-chart-3/10",
  "border-success/30 bg-success/10",
  "border-chart-2/30 bg-chart-2/10",
];

const CopingTools = () => {
  const { t } = useLanguage();
  const coping = useCopingToday();
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab");
  const tab: CopingTab = TABS.some((x) => x.value === requested) ? (requested as CopingTab) : "breathe";
  const setTab = (value: string) => setParams({ tab: value }, { replace: true });
  const [breathingActive, setBreathingActive] = useState(false);
  const [breathingPhase, setBreathingPhase] = useState<"inhale" | "hold1" | "exhale" | "hold2">("inhale");
  const [breathingLevel, setBreathingLevel] = useState(4);
  const [sessionDuration, setSessionDuration] = useState(5);
  const [currentCycle, setCurrentCycle] = useState(1);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [indicatorPosition, setIndicatorPosition] = useState({ x: 0, y: 0 });
  const animationFrameRef = useRef<number | null>(null);
  const phaseStartTimeRef = useRef<number>(0);
  const isActiveRef = useRef<boolean>(false);

  // How long each takes, so a member can pick one that fits the moment.
  const tools = [
    { id: "walk", title: t("coping.walk"), description: t("coping.walkDesc"), icon: Footprints, chip: "bg-success/15 text-success", minutes: 5 },
    { id: "call", title: t("coping.call"), description: t("coping.callDesc"), icon: Phone, chip: "bg-chart-3/15 text-chart-3", minutes: 10 },
    { id: "music", title: t("coping.music"), description: t("coping.musicDesc"), icon: Music, chip: "bg-chart-5/15 text-chart-5", minutes: 5 },
    { id: "read", title: t("coping.read"), description: t("coping.readDesc"), icon: Book, chip: "bg-warning/20 text-warning-strong", minutes: 2, tab: "affirmations" as const },
  ];

  const affirmations = [
    t("coping.affirmation1"),
    t("coping.affirmation2"),
    t("coping.affirmation3"),
    t("coping.affirmation4"),
    t("coping.affirmation5"),
    t("coping.affirmation6"),
  ];

  const totalCycles = Math.max(1, Math.floor((sessionDuration * 60) / (breathingLevel * 4)));
  const phaseDuration = breathingLevel * 1000;

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (breathingActive) {
      interval = setInterval(() => {
        setElapsedTime((t) => t + 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [breathingActive]);

  const startBreathing = () => {
    setBreathingActive(true);
    isActiveRef.current = true;
    setCurrentCycle(1);
    setElapsedTime(0);
    setBreathingPhase("inhale");
    setIndicatorPosition({ x: 0, y: 0 });
    requestAnimationFrame(() => {
      phaseStartTimeRef.current = Date.now();
      runBreathingCycle();
    });
  };

  const stopBreathing = () => {
    if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    isActiveRef.current = false;
    setBreathingActive(false);
    setElapsedTime(0);
    setCurrentCycle(1);
    setIndicatorPosition({ x: 0, y: 0 });
  };

  const getPhaseColor = (phase: string) => {
    switch (phase) {
      case "inhale": return "hsl(var(--primary))";
      case "hold1": return "hsl(var(--chart-5))";
      case "exhale": return "hsl(var(--success))";
      case "hold2": return "hsl(var(--warning))";
      default: return "hsl(var(--primary))";
    }
  };

  const getPhaseLabel = (phase: string) => {
    switch (phase) {
      case "inhale": return t("coping.inhale");
      case "hold1": 
      case "hold2": return t("coping.hold");
      case "exhale": return t("coping.exhale");
      default: return "";
    }
  };

  const runBreathingCycle = () => {
    const phases: Array<"inhale" | "hold1" | "exhale" | "hold2"> = ["inhale", "hold1", "exhale", "hold2"];
    let phaseIndex = 0;
    let cycleCount = 1;

    const animateIndicator = () => {
      if (!isActiveRef.current) return;

      const now = Date.now();
      const elapsed = now - phaseStartTimeRef.current;
      const progress = Math.min(elapsed / phaseDuration, 1);

      let x = 0, y = 0;
      const currentPhase = phases[phaseIndex];
      
      switch (currentPhase) {
        case "inhale":
          x = progress * 100;
          y = 0;
          break;
        case "hold1":
          x = 100;
          y = progress * 100;
          break;
        case "exhale":
          x = 100 - (progress * 100);
          y = 100;
          break;
        case "hold2":
          x = 0;
          y = 100 - (progress * 100);
          break;
      }

      setIndicatorPosition({ x, y });

      if (progress >= 1) {
        phaseIndex = (phaseIndex + 1) % phases.length;
        if (phaseIndex === 0) {
          cycleCount += 1;
          setCurrentCycle(cycleCount);
          if (cycleCount > totalCycles) {
            stopBreathing();
            coping.markDone("breathing"); // finished, not stopped early
            return;
          }
        }
        setBreathingPhase(phases[phaseIndex]);
        phaseStartTimeRef.current = Date.now();
      }

      animationFrameRef.current = requestAnimationFrame(animateIndicator);
    };

    animationFrameRef.current = requestAnimationFrame(animateIndicator);
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  // Changes at local midnight: the local calendar date counted as whole days.
  const today = new Date();
  const featured = Math.floor(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 86_400_000) % affirmations.length;

  const breathing = (
    <Section
      title={t("coping.boxBreathing")}
      description={t("coping.breatheHint")}
      actions={coping.doneToday("breathing") ? <DoneToday /> : undefined}
    >
      {!breathingActive ? (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <p id="breath-level" className="text-sm font-medium">{t("coping.breathingLevel")}</p>
              <div className="flex items-center gap-2" role="group" aria-labelledby="breath-level">
                <Button variant="outline" size="icon" className="h-11 w-11" aria-label={t("coping.shorter")} onClick={() => setBreathingLevel(Math.max(3, breathingLevel - 1))}>
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                </Button>
                <div className="flex-1 text-center text-2xl font-bold tabular-nums" aria-live="polite">{breathingLevel}s</div>
                <Button variant="outline" size="icon" className="h-11 w-11" aria-label={t("coping.longer")} onClick={() => setBreathingLevel(Math.min(8, breathingLevel + 1))}>
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              <p id="breath-duration" className="text-sm font-medium">{t("coping.sessionDuration")}</p>
              <Select value={sessionDuration.toString()} onValueChange={(v) => setSessionDuration(parseInt(v))}>
                <SelectTrigger className="h-11" aria-labelledby="breath-duration">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">1 {t("common.minute")}</SelectItem>
                  <SelectItem value="5">5 {t("common.minutes")}</SelectItem>
                  <SelectItem value="10">10 {t("common.minutes")}</SelectItem>
                  <SelectItem value="15">15 {t("common.minutes")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <Button onClick={startBreathing} className="min-h-11 w-full">
            <Play className="mr-2 h-4 w-4" aria-hidden />
            {fill(t("coping.startFor"), { minutes: sessionDuration })}
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="relative mx-auto aspect-square max-w-sm rounded-3xl bg-linear-to-br from-primary/10 to-success/10 p-10">
            <div className="absolute inset-10 rounded-2xl border-4 transition-colors duration-300" style={{ borderColor: getPhaseColor(breathingPhase) }}>
              <div
                className="absolute h-6 w-6 rounded-full"
                style={{
                  left: `${indicatorPosition.x}%`,
                  top: `${indicatorPosition.y}%`,
                  transform: "translate(-50%, -50%)",
                  backgroundColor: getPhaseColor(breathingPhase),
                  boxShadow: `0 0 20px ${getPhaseColor(breathingPhase)}`,
                  transition: "background-color 0.3s ease",
                }}
              />
            </div>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center" aria-live="polite">
              <p className="mb-2 text-4xl font-bold capitalize transition-colors duration-300 sm:text-5xl" style={{ color: getPhaseColor(breathingPhase) }}>
                {getPhaseLabel(breathingPhase)}
              </p>
              <p className="text-muted-foreground">
                {t("coping.cycle")} {currentCycle}/{totalCycles}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm text-muted-foreground">{t("coping.elapsedTime")}</p>
              <p className="text-2xl font-bold tabular-nums">{formatTime(elapsedTime)}</p>
            </div>
            <Button onClick={stopBreathing} variant="destructive" className="min-h-11">
              <StopCircle className="mr-2 h-4 w-4" aria-hidden />
              {t("coping.stop")}
            </Button>
          </div>
        </div>
      )}
    </Section>
  );

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PageHeader title={t("coping.fullTitle")} subtitle={t("hint.coping")} />

      <div className="mx-auto w-full max-w-6xl px-4 pb-6 pt-4">
        <Tabs value={tab} onValueChange={setTab} className="space-y-4 sm:space-y-6">
          <TabsList aria-label={t("coping.tabsLabel")} className={cn(segmentedList, "h-auto grid-cols-3")}>
            <SegmentedIndicator active={tab} />
            {TABS.map(({ value, labelKey, icon: Icon }) => (
              <TabsTrigger key={value} value={value} className={segmentedItem}>
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                <span className="min-w-0 break-words">{t(labelKey)}</span>
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="breathe" className="mt-0 grid grid-cols-1 items-start gap-4 sm:gap-6 lg:grid-cols-2">
            {breathing}
            <GuidedMeditations />
          </TabsContent>

          <TabsContent value="strategies" className="mt-0 grid grid-cols-1 items-start gap-4 sm:gap-6 lg:grid-cols-2">
            <Section title={t("coping.quickTitle")} description={t("coping.quickHint")}>
              <ul className="grid gap-3 sm:grid-cols-2">
                {tools.map((tool) => {
                  const body = (
                    <>
                      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", tool.chip)}>
                        <tool.icon className="h-5 w-5" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1 space-y-1">
                        <span className="block font-medium">{tool.title}</span>
                        <span className="block text-sm text-muted-foreground">{tool.description}</span>
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <Clock className="h-3 w-3" aria-hidden />
                          {fill(t("coping.takes"), { minutes: tool.minutes })}
                        </span>
                        {/* Away from the app: the member says when it's done. */}
                        {!tool.tab && (
                          <span className="block pt-1">
                            {coping.doneToday("strategy", tool.id) ? (
                              <DoneToday />
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8"
                                disabled={coping.recording}
                                onClick={() => coping.markDone("strategy", tool.id)}
                              >
                                {t("coping.markDone")}
                              </Button>
                            )}
                          </span>
                        )}
                      </span>
                    </>
                  );
                  const box = "flex h-full w-full items-start gap-3 rounded-lg border p-3 text-left";
                  return (
                    <li key={tool.id}>
                      {tool.tab ? (
                        <button
                          type="button"
                          onClick={() => setTab(tool.tab)}
                          className={cn(box, "transition-colors hover:bg-muted/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring")}
                        >
                          {body}
                        </button>
                      ) : (
                        <div className={box}>{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Section>
            <PersonalizedStrategies />
          </TabsContent>

          <TabsContent value="affirmations" className="mt-0">
            <Section title={t("coping.dailyAffirmations")} description={t("coping.affirmationsHint")}>
              <div className="space-y-4">
                <figure className="rounded-xl bg-gradient-primary p-6 text-center text-primary-foreground shadow-soft sm:p-8">
                  <figcaption className="text-sm font-medium opacity-90">{t("coping.todays")}</figcaption>
                  <blockquote className="mt-2 text-2xl font-semibold leading-snug sm:text-3xl">{affirmations[featured]}</blockquote>
                </figure>
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {affirmations.map((text, i) =>
                    i === featured ? null : (
                      <li key={i} className={cn("rounded-lg border p-4 text-sm font-medium", TINTS[i % TINTS.length])}>
                        {text}
                      </li>
                    ),
                  )}
                </ul>
              </div>
            </Section>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
};

export default CopingTools;

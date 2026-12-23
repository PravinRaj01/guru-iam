// The Dashboard's hero: the big days-sober counter members know from the old
// Dashboard (#151), with the climb to the next milestone, a line of
// motivation, sharing, and recording a relapse.
import { useEffect, useState } from "react";
import { differenceInDays, differenceInSeconds } from "date-fns";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Lightbulb, RefreshCw, Share2 } from "lucide-react";
import ShareMilestoneDialog from "@/components/community/ShareMilestoneDialog";
import { ProgressBar } from "@/components/blocks/ProgressBar";
import { RotatingStatus } from "@/components/blocks/RotatingStatus";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { dateLocales, fill } from "@guru/shared/i18n";
import { errorMessage } from "@guru/shared/logic/errors";
import { isMilestone, nextMilestone } from "@guru/shared/logic/milestones";
import { refreshAfterRelapse } from "@/lib/refreshAfterSave";
import { getMotivation } from "@guru/shared/api/aiService";
import { createRelapse } from "@guru/shared/api/recoveryService";
import { getAddictionContent } from "@/utils/addictionContent";
import { shareMilestone } from "@/utils/shareMilestone";

interface RecoveryHeroProps {
  userId: string;
  startDate: string;
  addictionType: string | null;
  /** Milestones are shared without the member's name unless they chose otherwise. */
  shareAnonymously: boolean;
  onRelapseRecorded: () => void;
}

/** Days, hours, minutes and seconds since the start, ticking every second. */
function useSoberTime(startDate: string) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const start = new Date(startDate);
  const seconds = Math.max(0, differenceInSeconds(now, start));
  return {
    days: Math.max(0, differenceInDays(now, start)),
    hours: Math.floor(seconds / 3600) % 24,
    minutes: Math.floor(seconds / 60) % 60,
    seconds: seconds % 60,
  };
}

/**
 * Shares a milestone in the community once, on the day it's reached (#147).
 * The key is kept per member and milestone, so reloads and ticks don't post again.
 */
function useMilestoneAutoShare(userId: string, days: number, anonymous: boolean) {
  useEffect(() => {
    if (!isMilestone(days)) return;
    const key = `guru_milestone_shared:${userId}:${days}`;
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, new Date().toISOString());
    // A refused post (offline, or an email not confirmed yet, #145) clears the
    // mark, so the next visit that day tries again.
    void shareMilestone(days, anonymous).then((result) => {
      if (!result.success) localStorage.removeItem(key);
    });
  }, [userId, days, anonymous]);
}

function Motivation({ addictionType }: { addictionType: string | null }) {
  const { t } = useLanguage();
  const { data, refetch, isFetching } = useQuery({
    queryKey: ["ai-motivation", addictionType],
    // The server never fails this, but a dropped connection can: fall back to a quote.
    queryFn: async () => {
      try {
        return (await getMotivation()).message;
      } catch {
        const quotes = getAddictionContent(addictionType).quotes;
        return quotes[Math.floor(Math.random() * quotes.length)];
      }
    },
    staleTime: 30 * 60_000,
    retry: 1,
  });
  return (
    <div className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/10 p-3 text-left">
      <Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-warning-strong" aria-hidden />
      <p className="min-w-0 flex-1 text-sm italic text-foreground">
        {data ?? (
          <RotatingStatus
            className="text-muted-foreground"
            label={t("motivation.generating")}
            lines={[t("motivation.loading1"), t("motivation.loading2"), t("motivation.loading3")]}
          />
        )}
      </p>
      <Button
        variant="ghost"
        size="icon"
        className="-my-1 h-9 w-9 shrink-0"
        onClick={() => refetch()}
        disabled={isFetching}
        aria-label={t("motivation.another")}
        title={t("motivation.another")}
      >
        <RefreshCw className={isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden />
      </Button>
    </div>
  );
}

export function RecoveryHero({ userId, startDate, addictionType, shareAnonymously, onRelapseRecorded }: RecoveryHeroProps) {
  const { t, language } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { days, hours, minutes, seconds } = useSoberTime(startDate);
  const [shareOpen, setShareOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  useMilestoneAutoShare(userId, days, shareAnonymously);

  const next = nextMilestone(days);
  const left = next ? next.days - days : 0;
  const toGo = left === 1 ? t("dashboard.hero.toGoOne") : fill(t("dashboard.hero.toGo"), { days: left });
  const since = new Intl.DateTimeFormat(dateLocales[language], { day: "numeric", month: "long", year: "numeric" }).format(
    new Date(startDate),
  );

  const recordRelapse = async () => {
    setRecording(true);
    try {
      // The server restarts the sober count in the same save (#13).
      await createRelapse();
      refreshAfterRelapse(queryClient);
      toast({ title: t("sobriety.recorded"), description: t("sobriety.recordedDesc") });
      onRelapseRecorded();
    } catch (error) {
      toast({ title: t("common.error"), description: errorMessage(error), variant: "destructive" });
    } finally {
      setRecording(false);
    }
  };

  const clock = [
    { value: hours, label: t("sobriety.hours") },
    { value: minutes, label: t("sobriety.minutes") },
    { value: seconds, label: t("sobriety.seconds") },
  ];

  return (
    <section
      aria-labelledby="hero-title"
      className="relative overflow-hidden rounded-2xl border border-warning/30 bg-card p-5 shadow-raised sm:p-8"
    >
      {/* The warm amber and green wash of the old counter. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-linear-to-br from-warning/15 via-transparent to-success/15" />
      <div className="relative grid gap-6 lg:grid-cols-2 lg:items-center lg:gap-10">
        <div className="space-y-5 text-center">
          <h2 id="hero-title" className="text-base font-semibold sm:text-lg">
            {t("sobriety.title")}
          </h2>
          <div>
            <p className="bg-linear-to-b from-warning to-warning-strong bg-clip-text pb-1 text-7xl font-bold leading-none tracking-tight tabular-nums text-transparent sm:text-8xl lg:text-9xl">
              {days}
            </p>
            <p className="mt-3 text-sm text-muted-foreground">{t("sobriety.keepGoing")}</p>
            <p className="mt-1 text-caption text-muted-foreground">{fill(t("dashboard.hero.since"), { date: since })}</p>
          </div>
          <div className="grid grid-cols-3 gap-2 border-t border-border/60 pt-4 sm:gap-4">
            {clock.map(({ value, label }) => (
              <div key={label} className="min-w-0 space-y-1">
                <p className="text-2xl font-bold tabular-nums sm:text-3xl">{value}</p>
                <p className="truncate text-xs text-muted-foreground">{label}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="min-w-0 space-y-5">
          {next ? (
            <div className="space-y-2">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="font-medium">{fill(t("dashboard.hero.next"), { label: t(next.labelKey) })}</span>
                <span className="text-muted-foreground">{toGo}</span>
              </p>
              <ProgressBar
                value={days - next.from}
                max={next.days - next.from}
                label={toGo}
                className="h-2.5"
                trackClassName="bg-background/70"
                fillClassName="bg-linear-to-r from-warning to-success"
              />
            </div>
          ) : (
            <p className="text-sm font-medium">{t("dashboard.hero.allMilestones")}</p>
          )}

          <Motivation addictionType={addictionType} />

          <div className="grid gap-2 sm:grid-cols-2">
            <Button className="min-h-11 bg-success text-success-foreground hover:bg-success/90" onClick={() => setShareOpen(true)}>
              <Share2 className="mr-2 h-4 w-4" aria-hidden />
              {t("sobriety.shareMilestone")}
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  className="min-h-11 border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={recording}
                >
                  <AlertCircle className="mr-2 h-4 w-4" aria-hidden />
                  {t("sobriety.iRelapsed")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent className="max-w-[90vw] sm:max-w-lg">
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("sobriety.recordRelapse")}</AlertDialogTitle>
                  <AlertDialogDescription>{t("sobriety.relapseDesc")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
                  <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                  <AlertDialogAction onClick={recordRelapse} disabled={recording} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                    {t("sobriety.recordRelapseBtn")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      </div>

      <ShareMilestoneDialog open={shareOpen} onClose={() => setShareOpen(false)} daysSober={days} />
    </section>
  );
}

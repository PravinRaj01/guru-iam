// The Dashboard's hero (#126): days sober, the climb to the next milestone, a
// line of motivation, sharing, and a quiet way to record a relapse.
import { useEffect, useState } from "react";
import { differenceInDays, differenceInMinutes } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import { Lightbulb, RefreshCw, Share2 } from "lucide-react";
import ShareMilestoneDialog from "@/components/community/ShareMilestoneDialog";
import { ProgressBar } from "@/components/blocks/ProgressBar";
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
import { dateLocales, fill } from "@/i18n";
import { errorMessage } from "@/lib/errors";
import { isMilestone, nextMilestone } from "@/lib/milestones";
import { getMotivation } from "@/services/aiService";
import { updateMyProfile } from "@/services/profileService";
import { createRelapse } from "@/services/recoveryService";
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

/** Days and minutes since the start, refreshed once a minute. */
function useSoberTime(startDate: string) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  const start = new Date(startDate);
  const minutes = Math.max(0, differenceInMinutes(now, start));
  return { days: Math.max(0, differenceInDays(now, start)), hours: Math.floor(minutes / 60) % 24, minutes: minutes % 60 };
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
    void shareMilestone(days, anonymous);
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
    <div className="flex items-start gap-3 rounded-md bg-accent/60 p-3 text-left">
      <Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden />
      <p className="min-w-0 flex-1 text-sm italic text-foreground">
        {data ?? <span className="text-muted-foreground">{t("motivation.generating")}</span>}
      </p>
      <Button
        variant="ghost"
        size="icon"
        className="-my-1 h-9 w-9 shrink-0"
        onClick={() => refetch()}
        disabled={isFetching}
        aria-label={t("motivation.generateNew")}
      >
        <RefreshCw className={isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden />
      </Button>
    </div>
  );
}

export function RecoveryHero({ userId, startDate, addictionType, shareAnonymously, onRelapseRecorded }: RecoveryHeroProps) {
  const { t, language } = useLanguage();
  const { toast } = useToast();
  const { days, hours, minutes } = useSoberTime(startDate);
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
      await createRelapse();
      await updateMyProfile({ sobriety_start_date: new Date().toISOString() });
      toast({ title: t("sobriety.recorded"), description: t("sobriety.recordedDesc") });
      onRelapseRecorded();
    } catch (error) {
      toast({ title: t("common.error"), description: errorMessage(error), variant: "destructive" });
    } finally {
      setRecording(false);
    }
  };

  return (
    <section aria-labelledby="hero-title" className="rounded-lg border bg-card p-4 shadow-soft sm:p-6">
      <div className="flex flex-col gap-5 md:flex-row md:items-center md:gap-8">
        <div className="text-center md:w-56 md:shrink-0">
          <h2 id="hero-title" className="text-sm font-medium text-muted-foreground">
            {t("sobriety.title")}
          </h2>
          <p className="text-display font-bold tabular-nums tracking-tight text-brand">{days}</p>
          <p className="text-sm text-muted-foreground">{fill(t("dashboard.hero.clock"), { hours, minutes })}</p>
          <p className="mt-1 text-caption text-muted-foreground">{fill(t("dashboard.hero.since"), { date: since })}</p>
        </div>

        <div className="min-w-0 flex-1 space-y-4">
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
              />
            </div>
          ) : (
            <p className="text-sm font-medium">{t("dashboard.hero.allMilestones")}</p>
          )}

          <Motivation addictionType={addictionType} />

          <div className="flex flex-wrap items-center gap-2">
            <Button className="min-h-11" onClick={() => setShareOpen(true)}>
              <Share2 className="mr-2 h-4 w-4" aria-hidden />
              {t("sobriety.shareMilestone")}
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" className="min-h-11 text-muted-foreground" disabled={recording}>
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

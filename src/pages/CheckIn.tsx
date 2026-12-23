// The daily check-in as three short steps (#127): mood, urges, then notes and
// save. A side panel shows the streak and whether today already has one.
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { differenceInCalendarDays } from "date-fns";
import { Flame, Loader2 } from "lucide-react";
import { Section } from "@/components/blocks/Section";
import { Stepper } from "@/components/blocks/Stepper";
import { ErrorState } from "@/components/blocks/ErrorState";
import { ListSkeleton } from "@/components/blocks/PageLoading";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { dateLocales, fill, type TranslationKey } from "@guru/shared/i18n";
import { errorMessage } from "@guru/shared/logic/errors";
import { refreshEarnings } from "@/lib/refreshAfterSave";
import { MOODS, moodFor } from "@guru/shared/logic/mood";
import { cn } from "@/lib/utils";
import { getMyProfile } from "@guru/shared/api/profileService";
import { createCheckIn, listCheckIns } from "@guru/shared/api/recoveryService";

const STEPS: TranslationKey[] = ["checkIn.step.mood", "checkIn.step.urge", "checkIn.step.notes"];

function StreakPanel({ userId }: { userId: string | undefined }) {
  const { t, language } = useLanguage();
  const profile = useQuery({
    queryKey: ["profile", userId],
    queryFn: getMyProfile,
    enabled: !!userId,
  });
  const latest = useQuery({
    queryKey: ["check-ins", userId, "latest"],
    queryFn: () => listCheckIns({ order: "desc", limit: 1 }),
    enabled: !!userId,
  });

  const last = latest.data?.[0];
  const daysSince = last ? differenceInCalendarDays(new Date(), new Date(last.created_at)) : null;
  // The stored streak only counts while the last check-in was today or yesterday.
  const alive = daysSince !== null && daysSince <= 1;
  const streak = alive ? (profile.data?.current_streak ?? 0) : 0;
  const best = profile.data?.longest_streak ?? 0;
  const status =
    daysSince === 0 && last
      ? fill(t("checkIn.doneToday"), {
          time: new Intl.DateTimeFormat(dateLocales[language], { hour: "numeric", minute: "2-digit" }).format(
            new Date(last.created_at),
          ),
        })
      : alive
        ? t("checkIn.keepItGoing")
        : t("checkIn.streakBroken");

  return (
    <Section title={t("checkIn.sideTitle")} description={t("checkIn.sideHint")}>
      {profile.isError || latest.isError ? (
        // Without this a failed load read as "streak broken" (#13).
        <ErrorState
          onRetry={() => {
            void profile.refetch();
            void latest.refetch();
          }}
          retrying={profile.isFetching || latest.isFetching}
        />
      ) : profile.isPending || latest.isPending ? (
        <ListSkeleton rows={1} />
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-brand">
              <Flame className="h-6 w-6" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-3xl font-semibold tabular-nums">
                {streak} <span className="text-base font-normal text-muted-foreground">{streak === 1 ? t("checkIn.day") : t("checkIn.days")}</span>
              </p>
              {best > 0 && (
                <p className="text-sm text-muted-foreground">
                  {t("checkIn.best")} {best} {best === 1 ? t("checkIn.day") : t("checkIn.days")}
                </p>
              )}
            </div>
          </div>
          <p className="text-sm">{status}</p>
        </div>
      )}
    </Section>
  );
}

const CheckIn = () => {
  const [step, setStep] = useState(1);
  const [mood, setMood] = useState<string | null>(null);
  const [urge, setUrge] = useState(0);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();
  const { t } = useLanguage();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const hints: Record<number, string> = {
    1: t("checkIn.moodHint"),
    2: t("checkIn.urgeHint"),
    3: t("checkIn.notesHint"),
  };
  const chosen = moodFor(mood);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    // Enter on an earlier step moves on, as its Next button would.
    if (step < 3) {
      if (mood) setStep(step + 1);
      return;
    }
    if (!mood || saving) return;
    setSaving(true);
    try {
      // The server saves the check-in and works out the streak and XP (#35).
      const saved = await createCheckIn({ mood, urge_intensity: urge, notes: notes.trim() || null });
      toast({
        title: t("checkIn.toastSaved"),
        description: fill(t("checkIn.toastXp"), { xp: saved.xp_awarded, streak: saved.current_streak }),
      });
      // The Dashboard, its mood pattern and the streak all read from these.
      // Not awaited: the Dashboard refetches its stale queries when it mounts.
      for (const key of ["dashboard", "mood-patterns", "check-ins"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      refreshEarnings(queryClient);
      navigate("/");
    } catch (error) {
      toast({ title: t("checkIn.saveFailed"), description: errorMessage(error), variant: "destructive" });
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PageHeader title={t("checkIn.title")} subtitle={t("hint.checkIn")} />

      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-start gap-4 px-4 pb-6 pt-4 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Section title={t("checkIn.flowTitle")}>
          <form onSubmit={handleSubmit} className="space-y-5">
            <Stepper current={step} total={STEPS.length} label={t(STEPS[step - 1])} />
            <p className="text-sm text-muted-foreground">{hints[step]}</p>

            {step === 1 && (
              <fieldset>
                <legend className="sr-only">{t("checkIn.howFeeling")}</legend>
                <div className="grid gap-2 sm:grid-cols-5">
                  {MOODS.map((m) => (
                    <label
                      key={m.value}
                      className={cn(
                        "flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition-colors sm:flex-col sm:justify-center sm:gap-1.5 sm:py-3",
                        "hover:bg-muted/60 has-checked:border-brand has-checked:bg-accent",
                        "has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-background",
                      )}
                    >
                      <input
                        type="radio"
                        name="mood"
                        value={m.value}
                        checked={mood === m.value}
                        onChange={() => setMood(m.value)}
                        className="sr-only"
                      />
                      <span className="text-2xl sm:text-3xl" aria-hidden>
                        {m.emoji}
                      </span>
                      <span className="min-w-0 text-sm font-medium sm:text-center">{t(m.labelKey)}</span>
                      <span className={cn("ml-auto h-2.5 w-2.5 shrink-0 rounded-full sm:ml-0", m.dotClass)} aria-hidden />
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            {step === 2 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <Label id="urge-label">{t("checkIn.urgeIntensity")}</Label>
                  <span className="text-2xl font-semibold tabular-nums text-brand">{urge}/10</span>
                </div>
                <Slider
                  value={[urge]}
                  onValueChange={([v]) => setUrge(v)}
                  min={0}
                  max={10}
                  step={1}
                  thumbLabel={t("checkIn.urgeIntensity")}
                  aria-labelledby="urge-label"
                  className="py-4"
                />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>0 · {t("checkIn.none")}</span>
                  <span>10 · {t("checkIn.extreme")}</span>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-3">
                {chosen && (
                  <p className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
                    <span aria-hidden>{chosen.emoji}</span>
                    {fill(t("checkIn.summary"), { mood: t(chosen.labelKey), urge })}
                  </p>
                )}
                <Label htmlFor="notes">{t("checkIn.notes")}</Label>
                <Textarea
                  id="notes"
                  placeholder={t("checkIn.notesPlaceholder")}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={4}
                  disabled={saving}
                />
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
              {step > 1 ? (
                <Button key="back" type="button" variant="outline" className="min-h-11" onClick={() => setStep(step - 1)} disabled={saving}>
                  {t("common.back")}
                </Button>
              ) : (
                <p className="text-sm text-muted-foreground">{!mood && t("checkIn.pickMoodFirst")}</p>
              )}
              {/* Each button has its own key, so Next never turns into Save under the click. */}
              {step === 1 && (
                <Button key="next-urge" type="button" className="min-h-11" disabled={!mood} onClick={() => setStep(2)}>
                  {t("checkIn.nextUrge")}
                </Button>
              )}
              {step === 2 && (
                <Button key="next-notes" type="button" className="min-h-11" onClick={() => setStep(3)}>
                  {t("checkIn.nextNotes")}
                </Button>
              )}
              {step === 3 && (
                <Button key="save" type="submit" className="min-h-11" disabled={saving}>
                  {saving ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                      {t("checkIn.saving")}
                    </>
                  ) : (
                    t("checkIn.saveAndReturn")
                  )}
                </Button>
              )}
            </div>
          </form>
        </Section>

        <aside>
          <StreakPanel userId={user?.id} />
        </aside>
      </div>
    </div>
  );
};

export default CheckIn;

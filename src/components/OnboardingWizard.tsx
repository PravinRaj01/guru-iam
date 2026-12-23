// Onboarding (#131): two named steps with "Step N of 2" and a bar. What the
// member is recovering from, then the day they started, which the streak
// counts from.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { CalendarIcon, Cigarette, Dices, Gamepad2, HelpCircle, Loader2, MonitorPlay, Pill, Wine, type LucideIcon } from "lucide-react";
import { Stepper } from "@/components/blocks/Stepper";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { dateLocales, type TranslationKey } from "@guru/shared/i18n";
import { cn } from "@/lib/utils";
import { auth } from "@guru/shared/api/authService";
import { updateMyProfile } from "@guru/shared/api/profileService";

const TYPES: { value: string; label: TranslationKey; icon: LucideIcon }[] = [
  { value: "alcohol", label: "onboarding.addiction.alcohol", icon: Wine },
  { value: "drugs", label: "onboarding.addiction.drugs", icon: Pill },
  { value: "smoking", label: "onboarding.addiction.smoking", icon: Cigarette },
  { value: "pornography", label: "onboarding.addiction.pornography", icon: MonitorPlay },
  { value: "gambling", label: "onboarding.addiction.gambling", icon: Dices },
  { value: "gaming", label: "onboarding.addiction.gaming", icon: Gamepad2 },
  { value: "other", label: "onboarding.addiction.other", icon: HelpCircle },
];

const STEPS: { name: TranslationKey; title: TranslationKey; hint: TranslationKey }[] = [
  { name: "onboarding.step1", title: "onboarding.welcome", hint: "onboarding.selectType" },
  { name: "onboarding.step2", title: "onboarding.whenStart", hint: "onboarding.selectDate" },
];

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh w-full bg-gradient-calm">
      <div className="mx-auto flex min-h-dvh max-w-3xl flex-col px-4 py-5 sm:py-6">
        <PublicHeader home="/" />
        <main className="flex flex-1 items-center justify-center py-8">{children}</main>
      </div>
    </div>
  );
}

export const OnboardingWizard = () => {
  const [step, setStep] = useState(1);
  const [selectedAddiction, setSelectedAddiction] = useState("");
  const [sobrietyDate, setSobrietyDate] = useState<Date>(new Date());
  const [loading, setLoading] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const { toast } = useToast();
  const navigate = useNavigate();
  const { t, language } = useLanguage();

  useEffect(() => {
    const checkAuth = async () => {
      const { data: { session } } = await auth.getSession();
      if (!session) {
        toast({ title: t("onboarding.signInFirst"), variant: "destructive" });
        navigate("/auth");
      }
      setCheckingAuth(false);
    };
    checkAuth();
  }, [navigate, toast, t]);

  const handleComplete = async () => {
    if (!selectedAddiction) {
      toast({ title: t("onboarding.pickType"), variant: "destructive" });
      return;
    }
    setLoading(true);
    try {
      const { data: { session } } = await auth.getSession();
      if (!session?.user) throw new Error(t("onboarding.signInFirst"));
      await updateMyProfile({
        addiction_type: selectedAddiction,
        sobriety_start_date: sobrietyDate.toISOString(),
        onboarding_completed: true,
      });
      toast({ title: t("onboarding.done"), description: t("onboarding.doneDesc") });
      navigate("/");
    } catch (error) {
      toast({
        title: t("onboarding.failed"),
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  if (checkingAuth) {
    return (
      <Frame>
        <p role="status" className="flex items-center gap-3 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden />
          {t("onboarding.settingUpAccount")}
        </p>
      </Frame>
    );
  }

  const current = STEPS[step - 1];
  const dateText = new Intl.DateTimeFormat(dateLocales[language], { dateStyle: "long" }).format(sobrietyDate);

  return (
    <Frame>
      <section
        aria-labelledby="onboarding-title"
        className="w-full rounded-xl border bg-card p-6 text-card-foreground shadow-soft sm:p-8"
      >
        <Stepper current={step} total={STEPS.length} label={t(current.name)} />

        <h1 id="onboarding-title" className="mt-6 text-title font-semibold tracking-tight">
          {t(current.title)}
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t(current.hint)}</p>

        {step === 1 && (
          <div role="radiogroup" aria-labelledby="onboarding-title" className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            {TYPES.map(({ value, label, icon: Icon }) => {
              const selected = selectedAddiction === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setSelectedAddiction(value)}
                  className={cn(
                    "flex min-h-24 flex-col items-center justify-center gap-2 rounded-lg border-2 p-4 text-center transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                    // Seven options: "Other" fills the last row on phones (2 columns) and desktop (4).
                    value === "other" && "col-span-2",
                    selected ? "border-primary bg-primary/10" : "border-border hover:border-primary/50",
                  )}
                >
                  <Icon className={cn("h-7 w-7", selected && "text-brand")} aria-hidden />
                  <span className="text-sm font-medium">{t(label)}</span>
                </button>
              );
            })}
          </div>
        )}

        {step === 2 && (
          <div className="mt-6 space-y-2">
            <p className="text-sm font-medium">{t("onboarding.sobrietyDate")}</p>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" className="min-h-11 w-full justify-start text-left font-normal">
                  <CalendarIcon className="mr-2 h-4 w-4" aria-hidden />
                  {dateText}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0">
                <Calendar
                  mode="single"
                  selected={sobrietyDate}
                  onSelect={(date) => date && setSobrietyDate(date)}
                  disabled={(date) => date > new Date()}
                  autoFocus
                />
              </PopoverContent>
            </Popover>
            <p className="text-xs text-muted-foreground">{t("onboarding.dateHint")}</p>
          </div>
        )}

        <div className="mt-8 flex flex-col-reverse gap-3 border-t pt-5 sm:flex-row sm:justify-between">
          {step === 2 ? (
            <Button variant="ghost" className="min-h-11" onClick={() => setStep(1)} disabled={loading}>
              {t("onboarding.back")}
            </Button>
          ) : (
            <span className="hidden sm:block" />
          )}
          {step === 1 ? (
            <Button className="min-h-11" onClick={() => setStep(2)} disabled={!selectedAddiction}>
              {t("onboarding.continue")}
            </Button>
          ) : (
            <Button className="min-h-11" onClick={handleComplete} disabled={loading}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
              {loading ? t("onboarding.settingUp") : t("onboarding.complete")}
            </Button>
          )}
        </div>
      </section>
    </Frame>
  );
};

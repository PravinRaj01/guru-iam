// Settings → Coach and check-ins, second region (#130): what the coach can do
// for the member, and the hidden way into the developer view (AI insights):
// the Konami code on a keyboard, or ten quick taps on the hint.
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Gamepad2 } from "lucide-react";
import { Section } from "@/components/blocks/Section";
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
import { useDevUnlocked } from "@/hooks/useDevUnlocked";
import { useToast } from "@/hooks/use-toast";
import type { TranslationKey } from "@/i18n";
import { cn } from "@/lib/utils";

const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
const TAPS = 10;

const CAN_DO: { title: TranslationKey; detail: TranslationKey }[] = [
  { title: "settings.canDo.goals", detail: "settings.canDo.goalsDetail" },
  { title: "settings.canDo.checkIns", detail: "settings.canDo.checkInsDetail" },
  { title: "settings.canDo.journal", detail: "settings.canDo.journalDetail" },
  { title: "settings.canDo.coping", detail: "settings.canDo.copingDetail" },
  { title: "settings.canDo.progress", detail: "settings.canDo.progressDetail" },
];

function Dots({ done, total }: { done: number; total: number }) {
  return (
    <div className="flex items-center gap-3 animate-fade-in">
      <div className="flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 p-2">
        <Gamepad2 className="h-4 w-4 text-primary" aria-hidden />
        <div className="flex gap-0.5">
          {Array.from({ length: total }, (_, i) => (
            <div
              key={i}
              className={cn(
                "h-1.5 w-1.5 rounded-full transition-all duration-300",
                i < done ? "bg-primary shadow-xs shadow-primary/50" : "bg-muted-foreground/20",
              )}
            />
          ))}
        </div>
      </div>
      <span className="text-xs font-medium text-primary">
        {done}/{total}
      </span>
    </div>
  );
}

export function CoachAbout() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { toast } = useToast();
  const devUnlocked = useDevUnlocked();
  const [keys, setKeys] = useState(0);
  const [taps, setTaps] = useState(0);
  const lastTap = useRef(0);

  const unlock = useCallback(() => {
    localStorage.setItem("devToolsUnlocked", "true");
    window.dispatchEvent(new Event("storage"));
    toast({ title: "🎮 Developer Mode Unlocked!", description: "You found the secret! AI Insights is now accessible." });
    navigate("/ai-observability");
  }, [navigate, toast]);

  // The settings page keeps every section mounted, so this listens on all of it.
  const progress = useRef<string[]>([]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const next = [...progress.current, event.key].slice(-KONAMI.length);
      if (!next.every((k, i) => k === KONAMI[i])) {
        progress.current = [];
        setKeys(0);
        return;
      }
      if (next.length === KONAMI.length) {
        progress.current = [];
        setKeys(0);
        unlock();
        return;
      }
      progress.current = next;
      setKeys(next.length);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [unlock]);

  const tap = () => {
    const now = Date.now();
    const count = now - lastTap.current > 2000 ? 1 : taps + 1;
    lastTap.current = now;
    if (count >= TAPS) {
      setTaps(0);
      unlock();
    } else {
      setTaps(count);
    }
  };

  return (
    <Section title={t("settings.canDo")} description={t("settings.canDoDesc")}>
      <div className="space-y-4">
        <ul className="space-y-2 text-sm">
          {CAN_DO.map((item) => (
            <li key={item.title}>
              <span className="font-medium">{t(item.title)}</span>
              <span className="text-muted-foreground">: {t(item.detail)}</span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">{t("settings.canDoNote")}</p>

        <div
          className="flex cursor-pointer select-none flex-col gap-2 rounded-lg border border-dashed border-muted-foreground/20 bg-muted/30 p-3"
          onClick={tap}
        >
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Gamepad2 className="h-4 w-4" aria-hidden />
            <span className="hidden lg:inline">{t("settings.easterEggKeys")}</span>
            <span className="lg:hidden">{t("settings.easterEggTaps")}</span>
          </div>
          {taps >= 3 && <Dots done={taps} total={TAPS} />}
          {keys >= 3 && (
            <div className="hidden lg:block">
              <Dots done={keys} total={KONAMI.length} />
            </div>
          )}
        </div>

        {devUnlocked && (
          <div className="space-y-3 border-t border-border/50 pt-3">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">AI Insights Dashboard</p>
                <p className="text-xs text-muted-foreground">Monitor AI interactions and performance</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => navigate("/ai-observability")}>
                Open
              </Button>
            </div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start text-xs text-muted-foreground hover:text-destructive"
                >
                  Disable AI Insights access
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent className="max-w-[90vw] sm:max-w-md">
                <AlertDialogHeader>
                  <AlertDialogTitle>Disable AI Insights?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will hide the AI Insights page from the sidebar. To re-enable it, you'll need to enter the
                    Konami code again in Settings.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
                  <AlertDialogCancel className="w-full sm:w-auto">{t("common.cancel")}</AlertDialogCancel>
                  <AlertDialogAction
                    className="w-full sm:w-auto"
                    onClick={() => {
                      localStorage.removeItem("devToolsUnlocked");
                      window.dispatchEvent(new Event("storage"));
                      toast({ title: "AI Insights disabled", description: "Enter the Konami code to unlock it again." });
                    }}
                  >
                    Disable
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        )}
      </div>
    </Section>
  );
}

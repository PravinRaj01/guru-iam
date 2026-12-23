import { useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { useNavigate } from "react-router";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  BookOpen,
  ClipboardCheck,
  Heart,
  MessageCircle,
  ThumbsDown,
  ThumbsUp,
  Wind,
  X,
} from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import type { TranslationKey } from "@guru/shared/i18n";
import {
  answerIntervention,
  proactiveCheck,
  type InterventionAction,
} from "@guru/shared/api/aiService";

interface ProactiveInterventionProps {
  onOpenChat?: () => void;
}

type Answer = Parameters<typeof answerIntervention>[1];

const DISMISSED_KEY = "dismissed_intervention_id";

// Each button is named for what happens when it's pressed. Talking to the
// coach is the main action; the rest share one quieter style (#193).
const ACTIONS: Record<InterventionAction, { label: TranslationKey; icon: LucideIcon; variant: "default" | "outline" }> = {
  talk_to_coach: { label: "proactive.action.talk", icon: MessageCircle, variant: "default" },
  try_coping_tool: { label: "proactive.action.coping", icon: Heart, variant: "outline" },
  try_meditation: { label: "proactive.action.meditation", icon: Wind, variant: "outline" },
  do_check_in: { label: "proactive.action.checkIn", icon: ClipboardCheck, variant: "outline" },
  write_journal: { label: "proactive.action.journal", icon: BookOpen, variant: "outline" },
};

/**
 * The coach's check-in on the dashboard. The server decides when to check in
 * (POST /ai/proactive-check) and keeps a cooldown; this dialog shows the
 * check-in, opens what the user picks, and records the answer.
 */
export function ProactiveIntervention({ onOpenChat }: ProactiveInterventionProps) {
  const [open, setOpen] = useState(false);
  const [dismissedId, setDismissedId] = useState<string | null>(() =>
    sessionStorage.getItem(DISMISSED_KEY),
  );
  const navigate = useNavigate();
  const { toast } = useToast();
  const { t } = useLanguage();

  const { data } = useQuery({
    queryKey: ["proactive-check"],
    // A failed check just means no dialog this time.
    queryFn: () => proactiveCheck().catch(() => null),
    refetchInterval: 5 * 60 * 1000,
    staleTime: 4 * 60 * 1000,
  });

  const intervention = data?.needs_intervention ? data.intervention : undefined;

  useEffect(() => {
    if (intervention && intervention.id !== dismissedId) setOpen(true);
  }, [intervention, dismissedId]);

  const answer = useMutation({
    mutationFn: ({ id, ...body }: Answer & { id: string }) => answerIntervention(id, body),
  });

  // Closes the dialog for this session and records the answer.
  const close = (body: Answer) => {
    setOpen(false);
    if (!intervention) return;
    sessionStorage.setItem(DISMISSED_KEY, intervention.id);
    setDismissedId(intervention.id);
    answer.mutate({ id: intervention.id, ...body });
  };

  const handleOpenChange = (next: boolean) => {
    if (next) setOpen(true);
    else close({ action_taken: "dismissed" });
  };

  const handleAction = (action: InterventionAction) => {
    close({ action_taken: action });
    switch (action) {
      case "talk_to_coach":
        onOpenChat?.();
        break;
      case "try_coping_tool":
      case "try_meditation":
        navigate("/coping");
        break;
      case "do_check_in":
        navigate("/check-in");
        break;
      case "write_journal":
        navigate("/journal");
        break;
    }
  };

  const handleFeedback = (wasHelpful: boolean) => {
    close({ action_taken: "feedback_only", was_helpful: wasHelpful });
    toast({
      title: t(wasHelpful ? "proactive.thanksYes" : "proactive.thanksNo"),
      description: t(wasHelpful ? "proactive.thanksYesDesc" : "proactive.thanksNoDesc"),
    });
  };

  const actions = (intervention?.suggested_actions ?? []).filter((a) => a in ACTIONS);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        hideClose
        className="max-h-[90dvh] overflow-y-auto outline-hidden sm:max-w-md"
        // Focus the panel, not the close button, so it doesn't open with a ring on ×.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
      >
        {/* Its own close button, labelled "Close for now": closing doesn't dismiss the check-in. */}
        <DialogClose asChild>
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-3 top-3 h-8 w-8"
            aria-label={t("proactive.closeForNow")}
          >
            <X className="h-4 w-4" aria-hidden />
          </Button>
        </DialogClose>
        {/* One type scale (#193): title, then the message at body size with
            room between lines, then smaller muted hints. */}
        <DialogHeader className="space-y-3 pr-8 text-left">
          <DialogTitle className="flex items-center gap-2.5 leading-snug">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10">
              <Heart className="h-4 w-4 text-primary" aria-hidden />
            </span>
            {t("proactive.title")}
          </DialogTitle>
          <DialogDescription className="whitespace-pre-line text-[0.9375rem] leading-relaxed text-foreground">
            {intervention?.message || t("proactive.fallback")}
          </DialogDescription>
        </DialogHeader>

        {actions.length > 0 && (
          <section aria-labelledby="proactive-actions" className="space-y-3">
            <p id="proactive-actions" className="text-sm leading-snug text-muted-foreground">
              {t("proactive.pickOne")}
            </p>
            <div className="flex flex-col gap-2">
              {actions.map((action) => {
                const { label, icon: Icon, variant } = ACTIONS[action];
                return (
                  <Button
                    key={action}
                    variant={variant}
                    className="h-auto min-h-10 w-full justify-start gap-2 whitespace-normal py-2 text-left"
                    onClick={() => handleAction(action)}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden />
                    {t(label)}
                  </Button>
                );
              })}
            </div>
          </section>
        )}

        <div className="flex items-center justify-between gap-3 border-t pt-4">
          <span className="text-sm text-muted-foreground">{t("proactive.helpful")}</span>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              aria-label={t("proactive.helpedYes")}
              onClick={() => handleFeedback(true)}
            >
              <ThumbsUp className="h-4 w-4" aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t("proactive.helpedNo")}
              onClick={() => handleFeedback(false)}
            >
              <ThumbsDown className="h-4 w-4" aria-hidden />
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default ProactiveIntervention;

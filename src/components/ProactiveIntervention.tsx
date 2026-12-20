import { useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";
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
import { useToast } from "@/hooks/use-toast";
import {
  answerIntervention,
  proactiveCheck,
  type InterventionAction,
} from "@/services/aiService";

interface ProactiveInterventionProps {
  onOpenChat?: () => void;
}

type Answer = Parameters<typeof answerIntervention>[1];

const DISMISSED_KEY = "dismissed_intervention_id";

// Each button is named for what happens when it's pressed.
const ACTIONS: Record<
  InterventionAction,
  { label: string; icon: LucideIcon; variant: "default" | "outline" | "secondary" }
> = {
  talk_to_coach: { label: "Talk to your coach", icon: MessageCircle, variant: "default" },
  try_coping_tool: { label: "Open coping tools", icon: Heart, variant: "secondary" },
  try_meditation: { label: "Try a meditation", icon: Wind, variant: "secondary" },
  do_check_in: { label: "Do a quick check-in", icon: ClipboardCheck, variant: "outline" },
  write_journal: { label: "Write in your journal", icon: BookOpen, variant: "outline" },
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
      title: wasHelpful ? "Glad it helped" : "Thanks for telling us",
      description: wasHelpful
        ? "Keep going. The coach is here whenever you need it."
        : "The coach will use this to do better next time.",
    });
  };

  const actions = (intervention?.suggested_actions ?? []).filter((a) => a in ACTIONS);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent hideClose className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        {/* Its own close button, labelled "Close for now": closing doesn't dismiss the check-in. */}
        <DialogClose asChild>
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-3 top-3 h-8 w-8"
            aria-label="Close for now"
          >
            <X className="h-4 w-4" aria-hidden />
          </Button>
        </DialogClose>
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="flex items-center gap-2">
            <Heart className="h-5 w-5 text-primary" aria-hidden />
            Your recovery coach
          </DialogTitle>
          <DialogDescription className="whitespace-pre-line pt-2 text-base text-foreground">
            {intervention?.message || "I noticed you might need some support. How can I help?"}
          </DialogDescription>
        </DialogHeader>

        {actions.length > 0 && (
          <section aria-labelledby="proactive-actions" className="mt-2 space-y-3">
            <p id="proactive-actions" className="text-sm text-foreground/80">
              Pick one to start now, or close this if you're fine for the moment.
            </p>
            <div className="flex flex-col gap-2">
              {actions.map((action) => {
                const { label, icon: Icon, variant } = ACTIONS[action];
                return (
                  <Button
                    key={action}
                    variant={variant}
                    className="w-full justify-start gap-2"
                    onClick={() => handleAction(action)}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                    {label}
                  </Button>
                );
              })}
            </div>
          </section>
        )}

        <div className="mt-4 flex items-center justify-between border-t pt-4">
          <span className="text-sm text-foreground/80">Was this check-in helpful?</span>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              aria-label="Yes, it helped"
              onClick={() => handleFeedback(true)}
            >
              <ThumbsUp className="h-4 w-4" aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label="No, it didn't help"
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

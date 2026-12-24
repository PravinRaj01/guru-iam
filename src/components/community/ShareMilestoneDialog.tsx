import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Share2, Loader2 } from "lucide-react";
import { ApiError } from "@/services/apiClient";
import { createPost, needsConfirmedEmail } from "@guru/shared/api/communityService";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@guru/shared/logic/errors";
import { useLanguage } from "@/contexts/LanguageContext";
import { fill } from "@guru/shared/i18n";
import { useCrisisPause } from "./CrisisPause";

interface ShareMilestoneDialogProps {
  open: boolean;
  onClose: () => void;
  daysSober?: number;
  /** Share a finished goal instead of a day count (#185). */
  goal?: string;
  /** Where the anonymous switch starts each time the dialog opens. */
  defaultAnonymous?: boolean;
  onShared?: () => void;
}

const ShareMilestoneDialog = ({ open, onClose, daysSober = 0, goal, defaultAnonymous = false, onShared }: ShareMilestoneDialogProps) => {
  const [message, setMessage] = useState("");
  const [anonymous, setAnonymous] = useState(defaultAnonymous);
  useEffect(() => {
    if (open) setAnonymous(defaultAnonymous);
  }, [open, defaultAnonymous]);
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const crisis = useCrisisPause();

  const maxChars = 280;
  const remainingChars = maxChars - message.length;

  const handleShare = async (crisisOk = false) => {
    setLoading(true);
    try {
      // The server moderates the post and refuses it with a 422, or holds it
      // for the helplines with a 409 (#288).
      await createPost(
        {
          type: goal ? "goal_completed" : "milestone",
          message:
            message.trim() ||
            (goal ? fill(t("community.shareGoal.default"), { goal }) : fill(t("community.share.default"), { days: daysSober })),
          anonymous,
        },
        crisisOk,
      );

      toast({
        title: t(goal ? "community.shareGoal.done" : "community.share.done"),
        description: t("community.share.doneDesc"),
      });

      setMessage("");
      // Show the new post now on the Community page and the dashboard card.
      queryClient.invalidateQueries({ queryKey: ["community-interactions"] });
      queryClient.invalidateQueries({ queryKey: ["recent-community"] });
      onShared?.();
      onClose();
    } catch (error) {
      if (crisis.pause(error, () => void handleShare(true))) return;
      const refused = error instanceof ApiError && error.status === 422;
      const unconfirmed = needsConfirmedEmail(error);
      toast({
        title: t(unconfirmed ? "community.confirmFirst" : refused ? "community.notAllowed" : "community.share.failed"),
        description: unconfirmed ? t("community.confirmFirstDesc") : errorMessage(error),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="bg-popover/95 backdrop-blur-xl border-border/50">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Share2 className="h-5 w-5 text-primary" />
            {t(goal ? "community.shareGoal.title" : "community.share.title")}
          </DialogTitle>
          <DialogDescription>
            {goal ? fill(t("community.shareGoal.desc"), { goal }) : fill(t("community.share.desc"), { days: daysSober })}
          </DialogDescription>
        </DialogHeader>
        
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="message">{t("community.share.message")}</Label>
              <span className={`text-xs ${remainingChars < 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
                {fill(t("community.share.left"), { count: remainingChars })}
              </span>
            </div>
            <Textarea
              id="message"
              placeholder={t("community.share.placeholder")}
              value={message}
              onChange={(e) => {
                if (e.target.value.length <= maxChars) {
                  setMessage(e.target.value);
                }
              }}
              rows={4}
              disabled={loading}
              maxLength={maxChars}
            />
          </div>

          <div className="flex items-center justify-between p-3 bg-muted/30 rounded-lg">
            <div className="space-y-0.5">
              <Label htmlFor="anonymous" className="text-sm font-medium">
                {t("community.share.anonymous")}
              </Label>
              <p className="text-xs text-muted-foreground">{t("community.share.anonymousHint")}</p>
            </div>
            <Switch
              id="anonymous"
              checked={anonymous}
              onCheckedChange={setAnonymous}
              disabled={loading}
            />
          </div>

          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={onClose}
              className="flex-1"
              disabled={loading}
            >
              {t("common.cancel")}
            </Button>
            <Button
              onClick={() => void handleShare()}
              className="flex-1 bg-gradient-primary"
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  {t("community.share.sharing")}
                </>
              ) : (
                <>
                  <Share2 className="h-4 w-4 mr-2" />
                  {t(goal ? "community.shareGoal.submit" : "community.share.submit")}
                </>
              )}
            </Button>
          </div>
        </div>
        {crisis.dialog}
      </DialogContent>
    </Dialog>
  );
};

export default ShareMilestoneDialog;

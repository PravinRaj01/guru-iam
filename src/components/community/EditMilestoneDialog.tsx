import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/services/apiClient";
import { editPost } from "@guru/shared/api/communityService";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@guru/shared/logic/errors";
import { useLanguage } from "@/contexts/LanguageContext";
import { useCrisisPause } from "./CrisisPause";

interface EditMilestoneDialogProps {
  open: boolean;
  onClose: () => void;
  interactionId: string;
  currentMessage: string;
  onUpdated: () => void;
}

const EditMilestoneDialog = ({ 
  open, 
  onClose, 
  interactionId, 
  currentMessage,
  onUpdated 
}: EditMilestoneDialogProps) => {
  const [message, setMessage] = useState(currentMessage);
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { t } = useLanguage();
  const crisis = useCrisisPause();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim() || loading) return;
    void save();
  };

  const save = async (crisisOk = false) => {
    setLoading(true);
    try {
      // The server moderates the edit and refuses it with a 422, or holds it
      // for the helplines with a 409 (#288).
      await editPost(interactionId, message.trim(), crisisOk);

      toast({
        title: t("community.edit.done"),
        description: t("community.edit.doneDesc"),
      });
      onUpdated();
      onClose();
    } catch (error) {
      if (crisis.pause(error, () => void save(true))) return;
      const refused = error instanceof ApiError && error.status === 422;
      toast({
        title: t(refused ? "community.notAllowed" : "common.error"),
        description: errorMessage(error),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("community.edit.title")}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Textarea
              value={message}
              onChange={(e) => setMessage(e.target.value.slice(0, 280))}
              placeholder={t("community.edit.placeholder")}
              className="min-h-[120px] resize-none"
              disabled={loading}
            />
            <p className="text-xs text-muted-foreground text-right mt-1">
              {message.length}/280
            </p>
          </div>

          <div className="flex gap-2 justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={!message.trim() || loading}>
              {loading ? t("community.edit.updating") : t("community.edit.update")}
            </Button>
          </div>
        </form>
        {crisis.dialog}
      </DialogContent>
    </Dialog>
  );
};

export default EditMilestoneDialog;

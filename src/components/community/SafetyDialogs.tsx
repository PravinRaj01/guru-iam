// #289: report a post or comment, or block whoever wrote it. Both act on what
// the member sees (a post or comment id), never on a user id, so an anonymous
// writer stays anonymous.
import { useEffect, useState } from "react";
import { Flag, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useLanguage } from "@/contexts/LanguageContext";
import { errorMessage } from "@guru/shared/logic/errors";
import {
  blockAuthor,
  REPORT_DETAILS_MAX,
  REPORT_REASONS,
  reportComment,
  reportPost,
  type ReportReason,
} from "@guru/shared/api/communityService";

export type SafetyTarget = { postId: string } | { commentId: string };

interface DialogProps {
  target: SafetyTarget | null;
  onClose: () => void;
  /** After it worked: the item is gone for this member, so refresh the lists. */
  onDone: () => void;
}

export function ReportDialog({ target, onClose, onDone }: DialogProps) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);

  // Each report starts empty.
  useEffect(() => {
    if (target) {
      setReason(null);
      setDetails("");
    }
  }, [target]);

  const isPost = !!target && "postId" in target;

  const send = async () => {
    if (!target || !reason || sending) return;
    setSending(true);
    try {
      const report = { reason, details };
      await ("postId" in target ? reportPost(target.postId, report) : reportComment(target.commentId, report));
      toast({ title: t("community.report.done"), description: t("community.report.doneDesc") });
      onClose();
      onDone();
    } catch (error) {
      toast({ title: t("common.error"), description: errorMessage(error), variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Flag className="h-4 w-4 text-destructive" aria-hidden />
            {t(isPost ? "community.report.postTitle" : "community.report.commentTitle")}
          </DialogTitle>
          <DialogDescription>{t("community.report.desc")}</DialogDescription>
        </DialogHeader>

        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium">{t("community.report.reasonLabel")}</legend>
          <RadioGroup value={reason ?? ""} onValueChange={(v) => setReason(v as ReportReason)} className="gap-2">
            {REPORT_REASONS.map((r) => (
              <Label
                key={r}
                htmlFor={`report-${r}`}
                className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 font-normal has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5"
              >
                <RadioGroupItem id={`report-${r}`} value={r} className="mt-0.5" />
                <span className="space-y-0.5">
                  <span className="block text-sm font-medium">{t(`community.report.reason.${r}`)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`community.report.reason.${r}Hint`)}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </fieldset>

        <div className="space-y-1">
          <Label htmlFor="report-details">{t("community.report.details")}</Label>
          <Textarea
            id="report-details"
            value={details}
            onChange={(e) => setDetails(e.target.value.slice(0, REPORT_DETAILS_MAX))}
            placeholder={t("community.report.detailsPlaceholder")}
            className="min-h-[72px] resize-none"
          />
          <p className="text-right text-xs text-muted-foreground">
            {details.length}/{REPORT_DETAILS_MAX}
          </p>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="destructive" onClick={send} disabled={!reason || sending}>
            {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            {t(sending ? "community.report.sending" : "community.report.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BlockDialog({ target, onClose, onDone }: DialogProps) {
  const { t } = useLanguage();
  const { toast } = useToast();

  const block = async () => {
    if (!target) return;
    try {
      await blockAuthor(target);
      toast({ title: t("community.block.done"), description: t("community.block.doneDesc") });
      onDone();
    } catch (error) {
      toast({ title: t("common.error"), description: errorMessage(error), variant: "destructive" });
    } finally {
      onClose();
    }
  };

  return (
    <AlertDialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("community.block.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("community.block.desc")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={block} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
            {t("community.block.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

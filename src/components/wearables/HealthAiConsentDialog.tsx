// Asked before Google Health readings can reach the shared AI models (#106):
// their free tiers may keep or use what they receive, so the user agrees first
// or uses their own model, where the readings go nowhere else.
import { useState } from "react";
import { useNavigate } from "react-router";
import { Cpu, Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "connect": before Google's screen. "allow": an existing connection the AI doesn't use yet. */
  mode: "connect" | "allow";
  busy: boolean;
  onAgree: () => void;
}

export function HealthAiConsentDialog({ open, onOpenChange, mode, busy, onAgree }: Props) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [agreed, setAgreed] = useState(false);
  const connect = mode === "connect";

  const change = (next: boolean) => {
    if (!next) setAgreed(false);
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && change(next)}>
      {/* Solid, unlike the glass default: what the user agrees to has to read clearly. */}
      <DialogContent className="max-h-[90vh] max-w-[92vw] overflow-y-auto bg-card dark:bg-card sm:max-w-lg">
        <DialogHeader className="text-left">
          {connect && <p className="text-xs font-medium text-muted-foreground">{t("healthConsent.step")}</p>}
          <DialogTitle>{t(connect ? "healthConsent.titleConnect" : "healthConsent.titleAllow")}</DialogTitle>
          <DialogDescription>
            {t("healthConsent.choose")} {t(connect ? "healthConsent.afterConnect" : "healthConsent.afterAllow")}
          </DialogDescription>
        </DialogHeader>

        <section
          aria-labelledby="shared-ai-heading"
          className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-4"
        >
          <h3 id="shared-ai-heading" className="flex items-center gap-2 text-sm font-semibold">
            <ShieldAlert className="h-4 w-4 text-warning-strong" aria-hidden />
            {t("healthConsent.sharedTitle")}
          </h3>
          <ul className="list-disc space-y-1.5 pl-5 text-sm">
            <li>{t("healthConsent.shared1")}</li>
            <li>{t("healthConsent.shared2")}</li>
            <li>{t("healthConsent.shared3")}</li>
          </ul>
        </section>

        <section aria-labelledby="own-ai-heading" className="space-y-2 rounded-lg border border-border p-4">
          <h3 id="own-ai-heading" className="flex items-center gap-2 text-sm font-semibold">
            <Cpu className="h-4 w-4 text-primary" aria-hidden />
            {t("healthConsent.ownTitle")}
          </h3>
          <p className="text-sm text-muted-foreground">{t("healthConsent.ownText")}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            // Long labels (Tamil) wrap instead of widening the dialog.
            className="h-auto min-h-9 whitespace-normal py-2"
            disabled={busy}
            onClick={() => {
              change(false);
              navigate("/settings#ai-model");
            }}
          >
            {t("healthConsent.ownButton")}
          </Button>
        </section>

        <div className="flex items-start gap-3 rounded-lg bg-muted/50 p-3">
          <Checkbox
            id="health-ai-consent"
            checked={agreed}
            onCheckedChange={(value) => setAgreed(value === true)}
            disabled={busy}
            className="mt-0.5"
          />
          <Label htmlFor="health-ai-consent" className="text-sm font-normal leading-snug">
            {t("healthConsent.agree")}
          </Label>
        </div>

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => change(false)}>
            {t("common.cancel")}
          </Button>
          <Button type="button" className="h-auto min-h-10 whitespace-normal py-2" disabled={!agreed || busy} onClick={onAgree}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            {t(connect ? "healthConsent.agreeConnect" : "healthConsent.agreeAllow")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

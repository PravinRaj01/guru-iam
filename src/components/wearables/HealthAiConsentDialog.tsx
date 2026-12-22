// Asked before Google Health readings can reach the shared AI models (#106):
// their free tiers may keep or use what they receive, so the user agrees first
// or uses their own model, where the readings go nowhere else.
import { useState } from "react";
import { useNavigate } from "react-router";
import { Cpu, Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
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
          {connect && <p className="text-xs font-medium text-muted-foreground">Step 1 of 3: Connect with Google</p>}
          <DialogTitle>{connect ? "Before you connect Google Health" : "Let the AI use your readings?"}</DialogTitle>
          <DialogDescription>
            Choose where your readings may go.{" "}
            {connect ? "Google's screen opens after you agree." : "You can stop it again at any time."}
          </DialogDescription>
        </DialogHeader>

        <section
          aria-labelledby="shared-ai-heading"
          className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-4"
        >
          <h3 id="shared-ai-heading" className="flex items-center gap-2 text-sm font-semibold">
            <ShieldAlert className="h-4 w-4 text-warning-strong" aria-hidden />
            On the free shared AI
          </h3>
          <ul className="list-disc space-y-1.5 pl-5 text-sm">
            <li>
              Your coach, insights and check-ins are answered by Groq, Google Gemini and SEA-LION on their free tiers.
            </li>
            <li>
              Google may use what Gemini receives to improve its products, and people at Google may read it. The
              others may keep it under their own terms.
            </li>
            <li>
              What they'd receive: readings such as heart rate, sleep and steps, with your recovery context. Never your
              name, email or Google account.
            </li>
          </ul>
        </section>

        <section aria-labelledby="own-ai-heading" className="space-y-2 rounded-lg border border-border p-4">
          <h3 id="own-ai-heading" className="flex items-center gap-2 text-sm font-semibold">
            <Cpu className="h-4 w-4 text-primary" aria-hidden />
            Keep it private instead
          </h3>
          <p className="text-sm text-muted-foreground">
            With your own AI model, your readings go to it and nowhere else, and you don't need to agree to this.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => {
              change(false);
              navigate("/settings#ai-model");
            }}
          >
            Use my own AI model instead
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
            I agree that the shared AI models may receive my Google Health readings.
          </Label>
        </div>

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => change(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={!agreed || busy} onClick={onAgree}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            {connect ? "Agree and connect Google Health" : "Agree and let the AI use them"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

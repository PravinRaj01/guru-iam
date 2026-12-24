// "Get help now" next to the coach (#129): the same lines the coach gives when it
// detects a crisis (@guru/shared/logic/crisis, kept in step with
// backend/app/services/ai/safety.py), one tap away and each one a call link.
import { ExternalLink, LifeBuoy, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useLanguage } from "@/contexts/LanguageContext";
import { CRISIS_LINES, EMERGENCY_NUMBER, HELPLINE_DIRECTORY } from "@guru/shared/logic/crisis";
import { cn } from "@/lib/utils";

export function CrisisHelp({ className }: { className?: string }) {
  const { t } = useLanguage();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={t("crisis.open")}
          className={cn(
            "border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive",
            className,
          )}
        >
          <LifeBuoy className="h-4 w-4" aria-hidden />
          {/* Short on phones so the chat title keeps its room. */}
          <span className="sm:hidden">{t("crisis.short")}</span>
          <span className="hidden sm:inline">{t("crisis.open")}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("crisis.title")}</DialogTitle>
          <DialogDescription>{t("crisis.description")}</DialogDescription>
        </DialogHeader>
        <CrisisLines />
      </DialogContent>
    </Dialog>
  );
}

/** The emergency number and the helplines, each a call link. Also shown before a
 * community post that sounds like a crisis (#288). */
export function CrisisLines() {
  const { t } = useLanguage();
  return (
    <div className="space-y-4">
      <ul className="space-y-2">
        <li>
          <a
            href={`tel:${EMERGENCY_NUMBER}`}
            className="flex min-h-14 items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 font-medium text-destructive"
          >
            <Phone className="h-5 w-5 shrink-0" aria-hidden />
            <span className="flex-1">{t("crisis.emergency")}</span>
            <span className="tabular-nums">{EMERGENCY_NUMBER}</span>
          </a>
        </li>
        {CRISIS_LINES.map((line) => (
          <li key={line.tel}>
            <a
              href={`tel:${line.tel}`}
              className="flex min-h-14 items-center gap-3 rounded-lg border px-4 py-3 hover:bg-accent"
            >
              <Phone className="h-5 w-5 shrink-0 text-brand" aria-hidden />
              <span className="flex-1">
                <span className="block font-medium">{line.name}</span>
                <span className="block text-xs text-muted-foreground">{t(line.hours)}</span>
              </span>
              <span className="font-medium tabular-nums">{line.number}</span>
            </a>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        {t("crisis.elsewhere")}{" "}
        <a
          href={HELPLINE_DIRECTORY}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-medium text-brand underline-offset-4 hover:underline"
        >
          findahelpline.com
          <ExternalLink className="h-3 w-3" aria-hidden />
        </a>
      </p>
    </div>
  );
}

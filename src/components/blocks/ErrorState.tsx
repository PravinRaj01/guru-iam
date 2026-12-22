// What a data page shows when loading fails: what went wrong and a Retry
// button (DESIGN_PLAN.md §6).
import type { ReactNode } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { cn } from "@/lib/utils";

interface ErrorStateProps {
  title?: ReactNode;
  description?: ReactNode;
  /** Shows a Retry button that calls this, such as a query's refetch. */
  onRetry?: () => void;
  /** True while the retry runs: the button spins and can't be pressed again. */
  retrying?: boolean;
  className?: string;
}

export function ErrorState({ title, description, onRetry, retrying = false, className }: ErrorStateProps) {
  const { t } = useLanguage();
  return (
    <div role="alert" className={cn("flex flex-col items-center gap-3 px-4 py-8 text-center", className)}>
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <AlertTriangle className="h-6 w-6" aria-hidden />
      </span>
      <div className="max-w-sm space-y-1">
        <p className="font-medium">{title ?? t("blocks.errorTitle")}</p>
        <p className="text-sm text-muted-foreground">{description ?? t("blocks.errorHint")}</p>
      </div>
      {onRetry && (
        <Button variant="outline" className="min-h-11" onClick={onRetry} disabled={retrying}>
          <RotateCw className={cn("mr-2 h-4 w-4", retrying && "animate-spin")} aria-hidden />
          {t("blocks.retry")}
        </Button>
      )}
    </div>
  );
}

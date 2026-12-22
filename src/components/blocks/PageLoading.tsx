// Skeletons shaped like the content they stand in for (DESIGN_PLAN.md §6), so
// the page doesn't jump when the data arrives.
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useLanguage } from "@/contexts/LanguageContext";
import { cn } from "@/lib/utils";

/** Announces "Loading" once to screen readers and hides the shapes from them. */
function LoadingRegion({ children, className }: { children: ReactNode; className?: string }) {
  const { t } = useLanguage();
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">{t("common.loading")}</span>
      <div aria-hidden>{children}</div>
    </div>
  );
}

function CardShape({ lines }: { lines: number }) {
  return (
    <div className="space-y-3 rounded-lg border bg-card p-4 shadow-soft sm:p-5">
      <Skeleton className="h-5 w-2/5" />
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn("h-4", i === lines - 1 ? "w-3/5" : "w-full")} />
      ))}
    </div>
  );
}

/** One card: a heading bar and a few lines of text. */
export function CardSkeleton({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <LoadingRegion className={className}>
      <CardShape lines={lines} />
    </LoadingRegion>
  );
}

/** A list of rows, each with a round icon and two lines. */
export function ListSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <LoadingRegion className={className}>
      <ul className="space-y-3">
        {Array.from({ length: rows }, (_, i) => (
          <li key={i} className="flex items-center gap-3">
            <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-4/5" />
            </div>
          </li>
        ))}
      </ul>
    </LoadingRegion>
  );
}

/** A whole page: the header lines and a grid of cards. */
export function PageLoading({ cards = 4, className }: { cards?: number; className?: string }) {
  return (
    <LoadingRegion className={cn("mx-auto w-full max-w-6xl space-y-6 px-4 pt-5 sm:pt-6", className)}>
      <div className="space-y-2">
        <Skeleton className="h-8 w-56 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {Array.from({ length: cards }, (_, i) => (
          <CardShape key={i} lines={2} />
        ))}
      </div>
    </LoadingRegion>
  );
}

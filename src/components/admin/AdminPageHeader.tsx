// The top of every admin page (#133): what the page is, one line on what it
// shows, and whether it updates by itself. The admin area is a work tool, so
// it stays in English like the rest of it.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Radio } from "lucide-react";
import { Badge } from "@/components/ui/badge";

interface AdminPageHeaderProps {
  icon: LucideIcon;
  title: string;
  /** One line: what this page shows and over what period. */
  description: string;
  /** The page polls for new data, so a "Live" badge says so. */
  live?: boolean;
  /** Extra items on the right, such as a refresh button. */
  actions?: ReactNode;
}

export function AdminPageHeader({ icon: Icon, title, description, live = true, actions }: AdminPageHeaderProps) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-brand">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h1 className="text-title font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p>
        </div>
      </div>
      {(live || actions) && (
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          {live && (
            <Badge variant="outline" className="gap-1.5">
              <Radio className="h-3 w-3 text-success motion-safe:animate-pulse" aria-hidden />
              Live
            </Badge>
          )}
        </div>
      )}
    </header>
  );
}

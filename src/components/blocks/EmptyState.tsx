// What a list or card shows before it has data: an icon, one line, and the
// action that fills it (DESIGN_PLAN.md §6).
import type { ReactNode } from "react";
import { Link } from "react-router";
import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface BlockAction {
  /** Named for the outcome, such as "Write your first entry". */
  label: string;
  /** A page to go to; otherwise onClick runs. */
  to?: string;
  onClick?: () => void;
}

interface EmptyStateProps {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: BlockAction;
  className?: string;
}

export function BlockActionButton({ action, variant = "default" }: { action: BlockAction; variant?: "default" | "outline" }) {
  if (action.to) {
    return (
      <Button asChild variant={variant} className="min-h-11">
        <Link to={action.to}>{action.label}</Link>
      </Button>
    );
  }
  return (
    <Button variant={variant} className="min-h-11" onClick={action.onClick}>
      {action.label}
    </Button>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center gap-3 px-4 py-8 text-center", className)}>
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-brand">
        <Icon className="h-6 w-6" aria-hidden />
      </span>
      <div className="max-w-sm space-y-1">
        <p className="font-medium">{title}</p>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {action && <BlockActionButton action={action} />}
    </div>
  );
}

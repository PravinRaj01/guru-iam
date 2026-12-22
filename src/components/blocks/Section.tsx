// A bordered region with a heading and a one-line instruction (common region,
// DESIGN_PLAN.md §6). Settings and forms group their controls in these.
import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface SectionProps {
  title: ReactNode;
  /** One line saying what to do here and what happens next. */
  description?: ReactNode;
  /** Buttons on the right of the heading. */
  actions?: ReactNode;
  children: ReactNode;
  /** Anchor for deep links such as /settings#ai-model. */
  id?: string;
  className?: string;
}

export function Section({ title, description, actions, children, id, className }: SectionProps) {
  const headingId = `${useId()}-title`;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn("scroll-mt-4 rounded-lg border bg-card text-card-foreground shadow-soft", className)}
    >
      <div className="px-4 pt-4 sm:px-5 sm:pt-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id={headingId} className="min-w-0 text-heading font-semibold">
            {title}
          </h2>
          {actions && <div className="-my-1.5 flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div>}
        </div>
        {/* Under the title row, full width, so actions never squeeze it into a column. */}
        {description && <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

import { useRef, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { SegmentedIndicator } from "@/components/blocks/SegmentedIndicator";
import { useLanguage } from "@/contexts/LanguageContext";
import { useDevUnlocked } from "@/hooks/useDevUnlocked";
import { sectionFor, visiblePages } from "@/lib/navigation";
import { segmentedActive, segmentedColumns, segmentedItem, segmentedList } from "@/lib/segmented";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: ReactNode;
  /** One line saying what to do on this page. */
  subtitle?: ReactNode;
  /** Buttons on the right, such as "New entry". */
  actions?: ReactNode;
  /** The page content's width, so the header lines up with it. */
  className?: string;
}

/**
 * The header at the top of every signed-in page (#124): title, what to do here,
 * actions, and the section's pages as tabs when the section has more than one.
 */
export function PageHeader({ title, subtitle, actions, className = "max-w-6xl" }: PageHeaderProps) {
  const { pathname } = useLocation();
  const { t } = useLanguage();
  const devUnlocked = useDevUnlocked();
  const section = sectionFor(pathname);
  const tabs = section ? visiblePages(section, devUnlocked) : [];
  const listRef = useRef<HTMLUListElement>(null);

  return (
    <div className={cn("mx-auto w-full px-4 pb-2 pt-6 sm:pt-8", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-title font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">{subtitle}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div>}
      </div>

      {tabs.length > 1 && (
        // The same segmented style as in-page tabs such as Community's (#153).
        // The header remounts with each page, so the pill remembers where it
        // was and slides from there (#159).
        <nav aria-label={t("shell.sectionPages")} className="mt-6">
          <ul ref={listRef} className={segmentedList} style={segmentedColumns(tabs.length)}>
            <SegmentedIndicator as="li" listRef={listRef} active={pathname} memoryKey={`section:${section?.id}`} />
            {tabs.map((page) => {
              const active = page.path === pathname;
              return (
                <li key={page.path} className="min-w-0">
                  <Link
                    to={page.path}
                    aria-current={active ? "page" : undefined}
                    className={cn(segmentedItem, "h-full", active && segmentedActive)}
                  >
                    <page.icon className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="min-w-0 break-words">{t(page.labelKey)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </div>
  );
}

import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { useLanguage } from "@/contexts/LanguageContext";
import { useDevUnlocked } from "@/hooks/useDevUnlocked";
import { sectionFor, visiblePages } from "@/lib/navigation";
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
        // Centred while the tabs fit (mx-auto on a w-max list); they scroll from
        // the start when they don't, with the scrollbar hidden (#151).
        <nav
          aria-label={t("shell.sectionPages")}
          className="-mx-4 mt-6 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <ul className="mx-auto flex w-max gap-1 rounded-full border bg-card/80 p-1 shadow-soft">
            {tabs.map((page) => {
              const active = page.path === pathname;
              return (
                <li key={page.path}>
                  <Link
                    to={page.path}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-10 items-center whitespace-nowrap rounded-full px-4 text-sm font-medium transition-colors",
                      "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-primary text-primary-foreground shadow-soft"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {t(page.labelKey)}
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

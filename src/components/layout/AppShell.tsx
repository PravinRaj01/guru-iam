// The frame around every signed-in page (#124): a top bar with the five section
// pills and the account menu, the chosen background, and on phones a bottom bar
// with the same five sections.
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { AppBackground } from "@/components/AppBackground";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { EmailConfirmBanner } from "@/components/layout/EmailConfirmBanner";
import { NotificationBell } from "@/components/layout/NotificationBell";
import { Wordmark } from "@/components/layout/Wordmark";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useLanguage } from "@/contexts/LanguageContext";
import { useDevUnlocked } from "@/hooks/useDevUnlocked";
import { useNavLabels } from "@/hooks/useNavLabels";
import { SECTIONS, sectionFor, visiblePages, type NavSection } from "@/lib/navigation";
import { cn } from "@/lib/utils";

/** Where a section's pill goes: its first page. */
const firstPath = (section: NavSection, devUnlocked: boolean) => visiblePages(section, devUnlocked)[0].path;

function TopBar({ activeId, devUnlocked }: { activeId?: string; devUnlocked: boolean }) {
  const { t } = useLanguage();
  return (
    <header className="glass relative z-30 shrink-0 border-b">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-3 sm:px-4">
        <Wordmark />
        <nav aria-label={t("shell.mainNav")} className="mx-auto hidden md:block">
          <ul className="flex items-center gap-1 rounded-full border bg-card p-1 shadow-soft">
            {SECTIONS.map((section) => {
              const active = section.id === activeId;
              const label = t(section.labelKey);
              return (
                <li key={section.id}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Link
                        to={firstPath(section, devUnlocked)}
                        aria-label={label}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex h-9 items-center gap-2 rounded-full px-3 text-sm font-medium transition-colors",
                          "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                        )}
                      >
                        <section.icon className="h-4 w-4 shrink-0" aria-hidden />
                        {/* Labels show from 1180 px; below that the pill is an icon with a tooltip. */}
                        <span className="hidden min-[1180px]:inline">{label}</span>
                      </Link>
                    </TooltipTrigger>
                    <TooltipContent className="min-[1180px]:hidden">{label}</TooltipContent>
                  </Tooltip>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="ml-auto flex items-center gap-1 md:ml-0">
          <NotificationBell />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}

function BottomBar({
  activeId,
  devUnlocked,
  showLabels,
}: {
  activeId?: string;
  devUnlocked: boolean;
  showLabels: boolean;
}) {
  const { t } = useLanguage();
  return (
    // A rounded dock floating over the page (#151, #195): the page scrolls on
    // behind it and shows through the glass, and the strip around it is empty.
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 px-3 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] md:hidden">
      <nav aria-label={t("shell.mainNav")} className="glass pointer-events-auto rounded-2xl border shadow-raised">
        <ul className={cn("grid grid-cols-5 px-1", showLabels ? "h-16" : "h-14")}>
          {SECTIONS.map((section) => {
            const active = section.id === activeId;
            const label = t(section.labelKey);
            return (
              <li key={section.id} className="min-w-0">
                <Link
                  to={firstPath(section, devUnlocked)}
                  aria-current={active ? "page" : undefined}
                  // Icons alone unless the member turned labels on; the name is
                  // still read out either way.
                  aria-label={showLabels ? undefined : label}
                  className={cn(
                    "flex h-full min-h-11 flex-col items-center justify-center gap-1 rounded-xl px-0.5 text-xs leading-tight",
                    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    active ? "font-semibold text-primary" : "font-medium text-muted-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "flex items-center justify-center rounded-full transition-colors",
                      showLabels ? "h-8 w-14" : "h-10 w-14",
                      active && "bg-primary text-primary-foreground shadow-soft",
                    )}
                  >
                    <section.icon className="h-5 w-5" aria-hidden />
                  </span>
                  {showLabels && <span className="w-full truncate text-center">{label}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const devUnlocked = useDevUnlocked();
  const [showLabels] = useNavLabels();
  const activeId = sectionFor(pathname)?.id;

  return (
    // data-vaul-drawer-wrapper: the page that steps back while a bottom sheet is open (#198).
    <div data-vaul-drawer-wrapper="" className="relative flex h-dvh w-full min-w-0 flex-col overflow-hidden bg-gradient-calm">
      <AppBackground />
      <TopBar activeId={activeId} devUnlocked={devUnlocked} />
      <EmailConfirmBanner />
      {/* The scrollbar's space is kept even on short pages, so moving between
          pages never shifts the content sideways (#159). On phones the room at
          the bottom lets the last item scroll clear of the floating bar. */}
      <main
        className={cn(
          "relative z-10 min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable] md:pb-0",
          showLabels
            ? "pb-[calc(env(safe-area-inset-bottom)+5rem)]"
            : "pb-[calc(env(safe-area-inset-bottom)+4.5rem)]",
        )}
      >
        {children}
      </main>
      <BottomBar activeId={activeId} devUnlocked={devUnlocked} showLabels={showLabels} />
    </div>
  );
}

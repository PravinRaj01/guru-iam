// Settings (#130): seven sections in a list, at most seven settings each. On a
// desktop the list stays on the left and the chosen section shows beside it;
// on a phone the list is its own screen and a section opens over it.
//
// The section lives in the address (#reminders, #ai-model), so links from other
// pages land on the right one and the phone's Back button returns to the list.
// Every section stays mounted while hidden, so an unsaved change in one
// survives a look at another.
import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Bell, Brain, ChevronLeft, ChevronRight, Cpu, Palette, Shield, User, UserCog, type LucideIcon } from "lucide-react";
import { ErrorState } from "@/components/blocks/ErrorState";
import { CardSkeleton } from "@/components/blocks/PageLoading";
import { PageHeader } from "@/components/layout/PageHeader";
import { AccountSection } from "@/components/settings/AccountSection";
import { AiModelCard } from "@/components/settings/AiModelCard";
import { AiPrivacyCard } from "@/components/settings/AiPrivacyCard";
import AppearanceSection from "@/components/settings/AppearanceSection";
import { CoachAbout } from "@/components/settings/CoachAbout";
import { CoachSection } from "@/components/settings/CoachSection";
import { ProfileSection } from "@/components/settings/ProfileSection";
import { RemindersSection } from "@/components/settings/RemindersSection";
import { SharingSection } from "@/components/settings/SharingSection";
import { BlockedMembers } from "@/components/settings/BlockedMembers";
import { profileKey } from "@/components/settings/useSaveProfile";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { TranslationKey } from "@guru/shared/i18n";
import { cn } from "@/lib/utils";
import { getMyProfile, type Profile } from "@guru/shared/api/profileService";

type SectionId = "profile" | "appearance" | "reminders" | "coach" | "sharing" | "ai" | "account";

const SECTIONS: { id: SectionId; icon: LucideIcon; label: TranslationKey; hint: TranslationKey }[] = [
  { id: "profile", icon: User, label: "settings.profile", hint: "settings.nav.profile" },
  { id: "appearance", icon: Palette, label: "settings.appearance", hint: "settings.nav.appearance" },
  { id: "reminders", icon: Bell, label: "settings.reminders", hint: "settings.nav.reminders" },
  { id: "coach", icon: Brain, label: "settings.coach", hint: "settings.nav.coach" },
  { id: "sharing", icon: Shield, label: "settings.sharing", hint: "settings.nav.sharing" },
  { id: "ai", icon: Cpu, label: "settings.ai", hint: "settings.nav.ai" },
  { id: "account", icon: UserCog, label: "settings.account", hint: "settings.nav.account" },
];

/** Anchors inside a section, and the old names of what moved, open their section. */
const ANCHORS: Record<string, SectionId> = {
  "ai-model": "ai",
  "ai-privacy": "ai",
  blocked: "sharing",
  language: "appearance",
  notifications: "reminders",
  privacy: "sharing",
};

function sectionForHash(hash: string): SectionId | null {
  const name = decodeURIComponent(hash.replace(/^#/, ""));
  if (SECTIONS.some((s) => s.id === name)) return name as SectionId;
  return ANCHORS[name] ?? null;
}

/** A section that needs the profile: a placeholder until it loads. */
function WithProfile({
  query,
  children,
}: {
  query: { data: Profile | null | undefined; isLoading: boolean; isError: boolean; refetch: () => unknown; isRefetching: boolean };
  children: (profile: Profile) => React.ReactNode;
}) {
  if (query.isLoading) return <CardSkeleton lines={5} />;
  if (query.isError || !query.data) {
    return (
      <div className="rounded-lg border bg-card shadow-soft">
        <ErrorState onRetry={() => query.refetch()} retrying={query.isRefetching} />
      </div>
    );
  }
  return <>{children(query.data)}</>;
}

const Settings = () => {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { pathname, hash } = useLocation();
  const contentRef = useRef<HTMLDivElement>(null);

  const chosen = sectionForHash(hash);
  // Without a choice a desktop shows the first section; a phone shows the list.
  const shown: SectionId = chosen ?? "profile";

  const profile = useQuery({
    queryKey: profileKey(user?.id),
    queryFn: getMyProfile,
    enabled: !!user?.id,
  });

  // A section link scrolls back to the top; an anchor inside one scrolls to it.
  // The router doesn't scroll to anchors by itself.
  const firstRun = useRef(true);
  useEffect(() => {
    const isFirst = firstRun.current;
    firstRun.current = false;
    const name = decodeURIComponent(hash.replace(/^#/, ""));
    if (name in ANCHORS && document.getElementById(name)) {
      const timer = window.setTimeout(
        () => document.getElementById(name)?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
        100,
      );
      return () => window.clearTimeout(timer);
    }
    if (!isFirst) contentRef.current?.closest("main")?.scrollTo?.({ top: 0 });
  }, [hash]);

  const panes: Record<SectionId, React.ReactNode> = {
    profile: <WithProfile query={profile}>{(p) => <ProfileSection profile={p} />}</WithProfile>,
    appearance: <AppearanceSection />,
    reminders: <WithProfile query={profile}>{(p) => <RemindersSection profile={p} />}</WithProfile>,
    coach: (
      <div className="space-y-6">
        <WithProfile query={profile}>{(p) => <CoachSection profile={p} />}</WithProfile>
        <CoachAbout />
      </div>
    ),
    sharing: (
      <div className="space-y-6">
        <WithProfile query={profile}>{(p) => <SharingSection profile={p} />}</WithProfile>
        <BlockedMembers />
      </div>
    ),
    ai: (
      <div className="space-y-6">
        <AiPrivacyCard />
        <AiModelCard />
      </div>
    ),
    account: <AccountSection />,
  };

  return (
    <div className="min-h-full">
      <PageHeader title={t("settings.title")} subtitle={t("settings.subtitle")} className="max-w-5xl" />

      <div className="container mx-auto max-w-5xl px-4 pb-10 pt-4 animate-fade-in lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start lg:gap-6">
        <nav
          aria-label={t("settings.sections")}
          className={cn("rounded-lg border bg-card p-2 shadow-soft lg:sticky lg:top-4", chosen && "hidden lg:block")}
        >
          <ul className="space-y-1">
            {SECTIONS.map(({ id, icon: Icon, label, hint }) => {
              const current = shown === id;
              return (
                <li key={id}>
                  <Link
                    to={{ pathname, hash: `#${id}` }}
                    aria-current={current ? "true" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-muted/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      // A phone's list has no "current" until a section opens.
                      current && (chosen ? "bg-primary/10 text-primary" : "lg:bg-primary/10 lg:text-primary"),
                    )}
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{t(label)}</span>
                      <span className="block text-xs text-muted-foreground">{t(hint)}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground lg:hidden" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div ref={contentRef} className={cn("min-w-0", !chosen && "hidden lg:block")}>
          <Link
            to={pathname}
            className="mb-4 inline-flex items-center gap-1 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
            {t("settings.allSections")}
          </Link>
          {SECTIONS.map(({ id }) => (
            // No id: the browser would jump to it and scroll the page title away.
            <div key={id} data-section={id} hidden={shown !== id}>
              {panes[id]}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default Settings;

// The app's five sections and the pages inside each (DESIGN_PLAN.md §5, #124).
// The top bar, the phone bottom bar and the page-header tabs all read this list.
import {
  BookOpen,
  Bot,
  ClipboardCheck,
  Heart,
  Home,
  LifeBuoy,
  LineChart,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
  Users,
  Watch,
  type LucideIcon,
} from "lucide-react";
import type { TranslationKey } from "@guru/shared/i18n/en";

export interface NavPage {
  path: string;
  labelKey: TranslationKey;
  /** Shown in the section's tabs (#153). */
  icon: LucideIcon;
  /** Shown only while the developer view is unlocked in Settings. */
  devOnly?: boolean;
}

export interface NavSection {
  id: "today" | "recovery" | "progress" | "coach" | "community";
  labelKey: TranslationKey;
  icon: LucideIcon;
  pages: NavPage[];
}

export const SECTIONS: NavSection[] = [
  { id: "today", labelKey: "nav.today", icon: Home, pages: [{ path: "/", labelKey: "nav.dashboard", icon: Home }] },
  {
    id: "recovery",
    labelKey: "nav.recovery",
    icon: Heart,
    pages: [
      { path: "/check-in", labelKey: "nav.checkIn", icon: ClipboardCheck },
      { path: "/journal", labelKey: "nav.journal", icon: BookOpen },
      { path: "/goals", labelKey: "nav.goals", icon: Target },
      { path: "/coping", labelKey: "nav.copingTools", icon: LifeBuoy },
    ],
  },
  {
    id: "progress",
    labelKey: "nav.section.progress",
    icon: TrendingUp,
    pages: [
      { path: "/progress", labelKey: "nav.progress", icon: LineChart },
      { path: "/achievements", labelKey: "nav.achievements", icon: Trophy },
      { path: "/wearables", labelKey: "nav.wearables", icon: Watch },
    ],
  },
  {
    id: "coach",
    labelKey: "nav.coach",
    icon: Bot,
    pages: [
      { path: "/ai-agent", labelKey: "nav.aiCoach", icon: Bot },
      { path: "/ai-observability", labelKey: "nav.aiInsights", icon: Sparkles, devOnly: true },
    ],
  },
  { id: "community", labelKey: "nav.community", icon: Users, pages: [{ path: "/community", labelKey: "nav.community", icon: Users }] },
];

/** The section a path belongs to, or null (Settings and other pages outside the sections). */
export function sectionFor(pathname: string): NavSection | null {
  return SECTIONS.find((s) => s.pages.some((p) => p.path === pathname)) ?? null;
}

/** A section's pages, without the developer-only ones unless the developer view is on. */
export function visiblePages(section: NavSection, devUnlocked: boolean): NavPage[] {
  return section.pages.filter((p) => devUnlocked || !p.devOnly);
}

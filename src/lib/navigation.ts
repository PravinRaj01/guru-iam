// The app's five sections and the pages inside each (DESIGN_PLAN.md §5, #124).
// The top bar, the phone bottom bar and the page-header tabs all read this list.
import { Bot, Heart, Home, TrendingUp, Users, type LucideIcon } from "lucide-react";
import type { TranslationKey } from "@/i18n/en";

export interface NavPage {
  path: string;
  labelKey: TranslationKey;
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
  { id: "today", labelKey: "nav.today", icon: Home, pages: [{ path: "/", labelKey: "nav.dashboard" }] },
  {
    id: "recovery",
    labelKey: "nav.recovery",
    icon: Heart,
    pages: [
      { path: "/check-in", labelKey: "nav.checkIn" },
      { path: "/journal", labelKey: "nav.journal" },
      { path: "/goals", labelKey: "nav.goals" },
      { path: "/coping", labelKey: "nav.copingTools" },
    ],
  },
  {
    id: "progress",
    labelKey: "nav.section.progress",
    icon: TrendingUp,
    pages: [
      { path: "/progress", labelKey: "nav.progress" },
      { path: "/achievements", labelKey: "nav.achievements" },
      { path: "/wearables", labelKey: "nav.wearables" },
    ],
  },
  {
    id: "coach",
    labelKey: "nav.coach",
    icon: Bot,
    pages: [
      { path: "/ai-agent", labelKey: "nav.aiCoach" },
      { path: "/ai-observability", labelKey: "nav.aiInsights", devOnly: true },
    ],
  },
  { id: "community", labelKey: "nav.community", icon: Users, pages: [{ path: "/community", labelKey: "nav.community" }] },
];

/** The section a path belongs to, or null (Settings and other pages outside the sections). */
export function sectionFor(pathname: string): NavSection | null {
  return SECTIONS.find((s) => s.pages.some((p) => p.path === pathname)) ?? null;
}

/** A section's pages, without the developer-only ones unless the developer view is on. */
export function visiblePages(section: NavSection, devUnlocked: boolean): NavPage[] {
  return section.pages.filter((p) => devUnlocked || !p.devOnly);
}

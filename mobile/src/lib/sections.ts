// The app's five sections, in the web's order (src/lib/navigation.ts), with
// the pages each will hold. The tab bar and the placeholder screens read this.
import type { Href } from "expo-router";
import type { AndroidSymbol, SFSymbol } from "expo-symbols";

import type { TranslationKey } from "@guru/shared/i18n";

export type SectionId = "today" | "recovery" | "progress" | "coach" | "community";

export interface SectionPage {
  labelKey: TranslationKey;
  webPath: string;
  /** Set once the app has the page itself; it opens there instead of the website. */
  route?: Href;
}

export interface Section {
  id: SectionId;
  /** The route inside (tabs). */
  route: "index" | "recovery" | "progress" | "coach" | "community";
  labelKey: TranslationKey;
  /** SF Symbol (iOS) and Material Symbol (Android). */
  icon: { sf: SFSymbol; md: AndroidSymbol };
  /** The pages it will hold, with their path on the website (src/lib/navigation.ts). */
  pages: SectionPage[];
}

/** The three pages inside the Recovery tab (M4), picked by its ?tab= parameter. */
export const RECOVERY_TABS = ["journal", "goals", "coping"] as const;
export type RecoveryTab = (typeof RECOVERY_TABS)[number];

/** The Recovery tab opened on one of its pages. */
export const recoveryTab = (tab: RecoveryTab): Href => ({ pathname: "/recovery", params: { tab } });

/** The pages inside the Progress tab: M6's two, and Health (M10). */
export const PROGRESS_TABS = ["progress", "achievements", "health"] as const;
export type ProgressTab = (typeof PROGRESS_TABS)[number];

/** The Progress tab opened on one of its pages. */
export const progressTab = (tab: ProgressTab): Href => ({ pathname: "/progress", params: { tab } });

export const SECTIONS: Section[] = [
  {
    id: "today",
    route: "index",
    labelKey: "nav.today",
    icon: { sf: "house.fill", md: "home" },
    pages: [{ labelKey: "nav.dashboard", webPath: "/" }],
  },
  {
    id: "recovery",
    route: "recovery",
    labelKey: "nav.recovery",
    icon: { sf: "heart.fill", md: "favorite" },
    pages: [
      { labelKey: "nav.checkIn", webPath: "/check-in", route: "/check-in" },
      { labelKey: "nav.journal", webPath: "/journal", route: recoveryTab("journal") },
      { labelKey: "nav.goals", webPath: "/goals", route: recoveryTab("goals") },
      { labelKey: "nav.copingTools", webPath: "/coping", route: recoveryTab("coping") },
    ],
  },
  {
    id: "progress",
    route: "progress",
    labelKey: "nav.section.progress",
    icon: { sf: "chart.line.uptrend.xyaxis", md: "trending_up" },
    pages: [
      { labelKey: "nav.progress", webPath: "/progress", route: progressTab("progress") },
      { labelKey: "nav.achievements", webPath: "/achievements", route: progressTab("achievements") },
      { labelKey: "nav.wearables", webPath: "/wearables", route: progressTab("health") },
    ],
  },
  {
    id: "coach",
    route: "coach",
    labelKey: "nav.coach",
    icon: { sf: "bubble.left.and.bubble.right.fill", md: "forum" },
    pages: [{ labelKey: "nav.aiCoach", webPath: "/ai-agent", route: "/coach" }],
  },
  {
    id: "community",
    route: "community",
    labelKey: "nav.community",
    icon: { sf: "person.3.fill", md: "group" },
    pages: [{ labelKey: "nav.community", webPath: "/community", route: "/community" }],
  },
];

export const section = (id: SectionId): Section => SECTIONS.find((s) => s.id === id)!;

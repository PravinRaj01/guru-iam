// The app's five sections, in the web's order (src/lib/navigation.ts), with
// the pages each will hold. The tab bar and the placeholder screens read this.
import type { AndroidSymbol, SFSymbol } from "expo-symbols";

import type { TranslationKey } from "@guru/shared/i18n";

export type SectionId = "today" | "recovery" | "progress" | "coach" | "community";

export interface Section {
  id: SectionId;
  /** The route inside (tabs). */
  route: "index" | "recovery" | "progress" | "coach" | "community";
  labelKey: TranslationKey;
  /** SF Symbol (iOS) and Material Symbol (Android). */
  icon: { sf: SFSymbol; md: AndroidSymbol };
  pages: TranslationKey[];
}

export const SECTIONS: Section[] = [
  { id: "today", route: "index", labelKey: "nav.today", icon: { sf: "house.fill", md: "home" }, pages: ["nav.dashboard"] },
  {
    id: "recovery",
    route: "recovery",
    labelKey: "nav.recovery",
    icon: { sf: "heart.fill", md: "favorite" },
    pages: ["nav.checkIn", "nav.journal", "nav.goals", "nav.copingTools"],
  },
  {
    id: "progress",
    route: "progress",
    labelKey: "nav.section.progress",
    icon: { sf: "chart.line.uptrend.xyaxis", md: "trending_up" },
    pages: ["nav.progress", "nav.achievements", "nav.wearables"],
  },
  {
    id: "coach",
    route: "coach",
    labelKey: "nav.coach",
    icon: { sf: "bubble.left.and.bubble.right.fill", md: "forum" },
    pages: ["nav.aiCoach"],
  },
  {
    id: "community",
    route: "community",
    labelKey: "nav.community",
    icon: { sf: "person.3.fill", md: "group" },
    pages: ["nav.community"],
  },
];

export const section = (id: SectionId): Section => SECTIONS.find((s) => s.id === id)!;

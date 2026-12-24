// The web's seven Settings sections (#130), in the same order with the same
// names, so a link to /settings#reminders on the web opens Reminders here too.
import type { SymbolViewProps } from "expo-symbols";

import type { TranslationKey } from "@guru/shared/i18n";

export type SettingsSectionId = "profile" | "appearance" | "reminders" | "coach" | "sharing" | "ai" | "account";

type Sym = SymbolViewProps["name"];
const sym = (ios: string, android: string): Sym => ({ ios, android, web: android }) as Sym;

export const SETTINGS_SECTIONS: { id: SettingsSectionId; icon: Sym; label: TranslationKey; hint: TranslationKey }[] = [
  { id: "profile", icon: sym("person", "person"), label: "settings.profile", hint: "settings.nav.profile" },
  {
    id: "appearance",
    icon: sym("paintpalette", "palette"),
    label: "settings.appearance",
    hint: "settings.nav.appearance",
  },
  { id: "reminders", icon: sym("bell", "notifications"), label: "settings.reminders", hint: "settings.nav.reminders" },
  { id: "coach", icon: sym("brain", "psychology"), label: "settings.coach", hint: "settings.nav.coach" },
  { id: "sharing", icon: sym("lock.shield", "shield"), label: "settings.sharing", hint: "settings.nav.sharing" },
  { id: "ai", icon: sym("cpu", "memory"), label: "settings.ai", hint: "settings.nav.ai" },
  {
    id: "account",
    icon: sym("person.crop.circle", "manage_accounts"),
    label: "settings.account",
    hint: "settings.nav.account",
  },
];

/** Anchors inside a section, and the old names of what moved, as the web reads them. */
const ANCHORS: Record<string, SettingsSectionId> = {
  "ai-model": "ai",
  "ai-privacy": "ai",
  language: "appearance",
  notifications: "reminders",
  privacy: "sharing",
};

/** The section a web hash ("#reminders", "#ai-model") names, or null. */
export function sectionForHash(hash: string): SettingsSectionId | null {
  const name = decodeURIComponent(hash.replace(/^#/, ""));
  const own = SETTINGS_SECTIONS.find((s) => s.id === name);
  return own ? own.id : (ANCHORS[name] ?? null);
}

export const isSettingsSection = (value: unknown): value is SettingsSectionId =>
  SETTINGS_SECTIONS.some((s) => s.id === value);

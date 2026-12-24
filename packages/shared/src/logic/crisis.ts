// The crisis lines the web's and the app's "Get help now" list: the same ones
// the coach gives when it detects a crisis (backend/app/services/ai/safety.py,
// checked 2026-12-16). Keep the lists in step.
import type { TranslationKey } from "../i18n";

export interface CrisisLine {
  name: string;
  hours: TranslationKey;
  /** As written for reading. */
  number: string;
  /** For a tel: link. */
  tel: string;
}

export const EMERGENCY_NUMBER = "999";

export const CRISIS_LINES: CrisisLine[] = [
  { name: "Befrienders KL", hours: "crisis.hours.allDay", number: "03-7627 2929", tel: "+60376272929" },
  { name: "Talian HEAL", hours: "crisis.hours.heal", number: "15555", tel: "15555" },
];

export const HELPLINE_DIRECTORY = "https://findahelpline.com";

// Buttons under a coach reply that open what the coach made (#270): "Open
// journal" after it saved an entry, "Open goals" after it set one. The server
// saves the write tools that went through in the reply's metadata as
// `done_tools` (backend/app/services/ai/agent.py); failed, refused or
// still-waiting calls aren't there, so a button never points at nothing.
// Deletes have nothing to open. Older replies, saved before done_tools, get none.
//
// The coach can also put a button to any page on purpose, with its
// show_app_page tool (#280): those pages come in `pages`, after the ones above.
import type { TranslationKey } from "../i18n";

/** The pages a button can open; kept in step with PAGES in
 * backend/app/services/ai/tools/navigation.py. */
export const COACH_DESTINATIONS = [
  "journal",
  "goals",
  "coping",
  "check_in",
  "progress",
  "achievements",
  "health",
  "community",
  "reminders",
] as const;
export type CoachDestination = (typeof COACH_DESTINATIONS)[number];

const DESTINATIONS: Record<string, CoachDestination> = {
  create_journal_entry: "journal",
  edit_journal_entry: "journal",
  create_goal: "goals",
  update_goal: "goals",
  complete_goal: "goals",
  create_check_in: "progress",
  log_coping_activity: "coping",
  schedule_reminder: "reminders",
};

export const COACH_DESTINATION_LABELS: Record<CoachDestination, TranslationKey> = {
  journal: "chatbot.open.journal",
  goals: "chatbot.open.goals",
  progress: "chatbot.open.progress",
  coping: "proactive.action.coping",
  check_in: "chatbot.open.checkIn",
  achievements: "chatbot.open.achievements",
  health: "chatbot.open.health",
  community: "chatbot.open.community",
  reminders: "chatbot.open.reminders",
};

function isDestination(value: unknown): value is CoachDestination {
  return typeof value === "string" && (COACH_DESTINATIONS as readonly string[]).includes(value);
}

/** Where the reply's buttons go, once each, in the order the coach did things. */
export function coachDestinations(metadata: Record<string, unknown> | null | undefined): CoachDestination[] {
  const done = Array.isArray(metadata?.done_tools) ? metadata.done_tools : [];
  const pages = Array.isArray(metadata?.pages) ? metadata.pages : [];
  const out: CoachDestination[] = [];
  for (const tool of done) {
    const to = typeof tool === "string" ? DESTINATIONS[tool] : undefined;
    if (to && !out.includes(to)) out.push(to);
  }
  for (const page of pages) {
    if (isDestination(page) && !out.includes(page)) out.push(page);
  }
  return out;
}

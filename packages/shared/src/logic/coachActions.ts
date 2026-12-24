// Buttons under a coach reply that open what the coach made (#270): "Open
// journal" after it saved an entry, "Open goals" after it set one. The server
// saves the write tools that went through in the reply's metadata as
// `done_tools` (backend/app/services/ai/agent.py); failed, refused or
// still-waiting calls aren't there, so a button never points at nothing.
// Deletes have nothing to open. Older replies, saved before done_tools, get none.
import type { TranslationKey } from "../i18n";

export type CoachDestination = "journal" | "goals" | "progress" | "coping";

const DESTINATIONS: Record<string, CoachDestination> = {
  create_journal_entry: "journal",
  edit_journal_entry: "journal",
  create_goal: "goals",
  update_goal: "goals",
  complete_goal: "goals",
  create_check_in: "progress",
  log_coping_activity: "coping",
};

export const COACH_DESTINATION_LABELS: Record<CoachDestination, TranslationKey> = {
  journal: "chatbot.open.journal",
  goals: "chatbot.open.goals",
  progress: "chatbot.open.progress",
  coping: "proactive.action.coping",
};

/** Where the reply's buttons go, once each, in the order the coach did things. */
export function coachDestinations(metadata: Record<string, unknown> | null | undefined): CoachDestination[] {
  const done = metadata?.done_tools;
  if (!Array.isArray(done)) return [];
  const out: CoachDestination[] = [];
  for (const tool of done) {
    const to = typeof tool === "string" ? DESTINATIONS[tool] : undefined;
    if (to && !out.includes(to)) out.push(to);
  }
  return out;
}

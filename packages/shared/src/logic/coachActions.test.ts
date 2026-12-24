import { describe, expect, it } from "vitest";

import { coachDestinations } from "./coachActions";

describe("coachDestinations", () => {
  it("opens what the coach made, once each and in order", () => {
    expect(
      coachDestinations({ done_tools: ["create_check_in", "create_journal_entry", "edit_journal_entry", "create_goal"] }),
    ).toEqual(["progress", "journal", "goals"]);
  });

  it("has nothing to open after a delete or a read", () => {
    expect(coachDestinations({ done_tools: ["delete_goal", "get_user_progress"] })).toEqual([]);
  });

  it("adds the pages the coach chose to show, after what it made", () => {
    expect(coachDestinations({ done_tools: ["create_goal"], pages: ["coping", "goals", "health"] })).toEqual([
      "goals",
      "coping",
      "health",
    ]);
    expect(coachDestinations({ pages: ["check_in", "settings", 3] })).toEqual(["check_in"]);
  });

  it("opens the reminder settings after the coach set the reminder, or couldn't (#286)", () => {
    expect(coachDestinations({ done_tools: ["schedule_reminder"] })).toEqual(["reminders"]);
    expect(coachDestinations({ pages: ["reminders"] })).toEqual(["reminders"]);
  });

  it("gives older replies, and odd metadata, no buttons", () => {
    expect(coachDestinations({ tools_used: ["create_goal"] })).toEqual([]);
    expect(coachDestinations(null)).toEqual([]);
    expect(coachDestinations({ done_tools: "create_goal" })).toEqual([]);
    expect(coachDestinations({ done_tools: [42, null] })).toEqual([]);
  });
});

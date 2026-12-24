import { describe, expect, it } from "vitest";

import { translations, type TranslationKey } from "../i18n";
import type { NotificationType } from "../api/notificationService";
import { notificationText } from "./notificationText";

const t = (key: TranslationKey) => translations.en[key];
const ta = (key: TranslationKey) => translations.ta[key];

describe("notificationText", () => {
  it("words a comment on your post without a name (#292)", () => {
    expect(notificationText({ type: "community_comment", data: { post_id: "p1" } }, t)).toEqual({
      title: "New comment on your post",
      body: "Tap to read it.",
    });
  });

  it("counts the loves on your post (#292)", () => {
    expect(notificationText({ type: "community_love", data: { count: 1 } }, t).title).toBe("Someone loved your post");
    expect(notificationText({ type: "community_love", data: { count: 5 } }, t).title).toBe("5 people loved your post");
    expect(notificationText({ type: "community_love", data: { count: 5 } }, ta).title).toBe(
      "5 பேர் உங்கள் பதிவை விரும்பினர்",
    );
  });

  it("still words a kind it doesn't know, so an older app never breaks", () => {
    const later = { type: "something_new" as NotificationType, data: {} };
    expect(notificationText(later, t)).toEqual({ title: "Something new in Guru", body: "Tap to open it." });
  });
});

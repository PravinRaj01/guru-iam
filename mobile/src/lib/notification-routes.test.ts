import { appRoute } from "@/lib/notification-routes";

describe("appRoute", () => {
  it("opens a post's comments from a community notification (#292)", () => {
    expect(appRoute("/community?post=p1")).toEqual({ pathname: "/post/[id]", params: { id: "p1", anonymous: "0" } });
    expect(appRoute("/community?post=p1&anonymous=1")).toEqual({
      pathname: "/post/[id]",
      params: { id: "p1", anonymous: "1" },
    });
    expect(appRoute("/community")).toBe("/community");
  });

  it.each([
    ["/check-in", "/check-in"], // the daily reminder: the app has it
    ["/progress", { pathname: "/progress", params: { tab: "progress" } }], // the weekly report
    ["/achievements", { pathname: "/progress", params: { tab: "achievements" } }], // milestones
    ["/wearables", { pathname: "/progress", params: { tab: "health" } }], // Health (M10)
    ["/ai-agent", "/coach"],
    ["/settings", "/settings"], // the test notification
    ["/settings#reminders", { pathname: "/settings/[section]", params: { section: "reminders" } }],
    ["/settings#ai-model", { pathname: "/settings/[section]", params: { section: "ai" } }],
    ["/settings#nowhere", "/settings"],
    ["/community", "/community"],
    ["/", "/"],
  ])("opens %s at %s", (url, route) => {
    expect(appRoute(url)).toEqual(route);
  });

  it("opens a coach check-in at its conversation", () => {
    expect(appRoute("/ai-agent?conversation=abc")).toEqual({ pathname: "/coach", params: { conversation: "abc" } });
  });

  it.each(["journal", "goals", "coping"])("opens /%s in its Recovery tab", (tab) => {
    expect(appRoute(`/${tab}`)).toEqual({ pathname: "/recovery", params: { tab } });
  });

  it.each([undefined, null, 42, "", "https://evil.example/check-in", "/nowhere"])(
    "opens Today for anything else (%p)",
    (url) => {
      expect(appRoute(url)).toBe("/");
    },
  );
});

import { appRoute } from "@/lib/notification-routes";

describe("appRoute", () => {
  it.each([
    ["/check-in", "/check-in"], // the daily reminder: the app has it
    ["/progress", "/progress"], // the weekly report
    ["/achievements", "/progress"], // milestones: their section until the app has the page
    ["/ai-agent?conversation=abc", "/coach"], // a coach check-in
    ["/settings", "/settings"], // the test notification
    ["/settings#reminders", "/settings"],
    ["/community", "/community"],
    ["/", "/"],
  ])("opens %s at %s", (url, route) => {
    expect(appRoute(url)).toBe(route);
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

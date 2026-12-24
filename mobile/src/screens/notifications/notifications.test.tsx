import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Alert } from "react-native";

import type { AppNotification } from "@guru/shared/api/notificationService";

import { Notifications } from "@/screens/notifications";
import { fakeApi, profile, renderWithProviders, saveSession } from "@/test-utils";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

const item = (overrides: Partial<AppNotification> = {}): AppNotification => ({
  id: "n1",
  type: "daily_reminder",
  data: { streak: 3 },
  url: "/check-in",
  read_at: null,
  created_at: new Date().toISOString(),
  ...overrides,
});

const LIST = [
  item(),
  item({ id: "n2", type: "milestone_alert", data: { days: 7 }, url: "/achievements" }),
  item({
    id: "n3",
    type: "weekly_report",
    data: { check_ins: 5, journal_entries: 2, streak: 4 },
    url: "/progress",
    read_at: "2026-12-20T00:00:00Z",
  }),
];

beforeEach(() => {
  saveSession();
  jest.mocked(router.push).mockClear();
});

function routes(extra: Record<string, unknown> = {}) {
  return {
    "GET /profiles/me": { body: profile() },
    "GET /notifications": { body: { items: LIST, unread: 2 } },
    ...extra,
  } as Parameters<typeof fakeApi>[0];
}

describe("Notifications", () => {
  it("shows new ones and earlier ones in their own groups, in the member's words", async () => {
    fakeApi(routes());
    await renderWithProviders(<Notifications />);

    expect(await screen.findByRole("header", { name: "New" })).toBeTruthy();
    expect(screen.getByRole("header", { name: "Earlier" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^New, Time to check in\. Day 4: keep your streak going/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^New, 7 days sober!/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Your weekly report\. Check-ins: 5/ })).toBeTruthy();
  });

  it("opens a tapped one in the app and marks it read", async () => {
    const api = fakeApi(routes({ "POST /notifications/read": { body: { unread: 1 } } }));
    await renderWithProviders(<Notifications />);

    await fireEvent.press(await screen.findByRole("button", { name: /^New, 7 days sober!/ }));

    expect(router.push).toHaveBeenCalledWith({ pathname: "/progress", params: { tab: "achievements" } });
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        expect.stringContaining("/notifications/read"),
        expect.objectContaining({ body: JSON.stringify({ ids: ["n2"] }) }),
      ),
    );
  });

  it("marks them all read", async () => {
    const api = fakeApi(routes({ "POST /notifications/read": { body: { unread: 0 } } }));
    await renderWithProviders(<Notifications />);

    await fireEvent.press(await screen.findByRole("button", { name: "Mark all read" }));

    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        expect.stringContaining("/notifications/read"),
        expect.objectContaining({ body: "{}" }),
      ),
    );
  });

  it("asks before clearing them all", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const api = fakeApi(routes({ "DELETE /notifications": { status: 204 } }));
    await renderWithProviders(<Notifications />);

    await fireEvent.press(await screen.findByRole("button", { name: "Clear all" }));
    expect(api).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: "DELETE" }));

    const confirm = alert.mock.calls[0][2]!.find((b) => b.style === "destructive")!;
    await act(async () => confirm.onPress!());
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        expect.stringContaining("/notifications"),
        expect.objectContaining({ method: "DELETE" }),
      ),
    );
    alert.mockRestore();
  });

  it("offers to turn notifications on when there are none yet", async () => {
    fakeApi(routes({ "GET /notifications": { body: { items: [], unread: 0 } } }));
    await renderWithProviders(<Notifications />);

    const empty = await screen.findByRole("header", { name: "No notifications yet" });
    expect(empty).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Turn on notifications" })).toBeTruthy();
  });

  it("links to the reminder settings once notifications are on", async () => {
    (jest.requireMock("expo-notifications") as { __state: { permission: object } }).__state.permission = {
      granted: true,
      status: "granted",
      canAskAgain: true,
    };
    fakeApi(
      routes({ "GET /notifications": { body: { items: [], unread: 0 } }, "POST /push/devices": { status: 204 } }),
    );
    await renderWithProviders(<Notifications />);

    await fireEvent.press(await screen.findByRole("button", { name: "Set up reminders" }));
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(expect.stringMatching(/\/settings#reminders$/));
  });

  it("says when the list can't be loaded", async () => {
    fakeApi(routes({ "GET /notifications": { status: 500, body: { detail: "down" } } }));
    await renderWithProviders(<Notifications />);

    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByText("Couldn't load this")).toBeTruthy();
  });
});

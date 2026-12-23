import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Language } from "@guru/shared/i18n";
import { notificationText } from "@guru/shared/logic/notificationText";
import { en } from "@guru/shared/i18n/en";
import type { AppNotification } from "@guru/shared/api/notificationService";
import { renderWithApp } from "@/test/renderWithApp";
import { NotificationBell } from "./NotificationBell";

const api = vi.hoisted(() => ({
  items: [] as AppNotification[],
  list: vi.fn(),
  markRead: vi.fn(),
  markUnread: vi.fn(),
  remove: vi.fn(),
  clear: vi.fn(),
}));

vi.mock("@guru/shared/api/notificationService", () => ({
  listNotifications: api.list,
  markNotificationsRead: api.markRead,
  markNotificationsUnread: api.markUnread,
  removeNotification: api.remove,
  clearNotifications: api.clear,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-a" } }) }));

beforeAll(() => {
  // A desktop width: the popover, not the phone sheet.
  const noop = () => {};
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, addEventListener: noop, removeEventListener: noop }) as unknown as MediaQueryList;
});

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const note = (id: string, type: AppNotification["type"], data: Record<string, unknown>, read = false): AppNotification => ({
  id,
  type,
  data,
  url: type === "milestone_alert" ? "/achievements" : "/check-in",
  read_at: read ? ago(1) : null,
  created_at: ago(Number(id) * 10),
});

beforeEach(() => {
  api.items = [];
  api.list.mockReset().mockImplementation(async () => ({
    items: api.items,
    unread: api.items.filter((n) => !n.read_at).length,
  }));
  api.markRead.mockReset().mockImplementation(async (ids?: string[]) => {
    api.items = api.items.map((n) => (!ids || ids.includes(n.id) ? { ...n, read_at: ago(0) } : n));
    return { unread: api.items.filter((n) => !n.read_at).length };
  });
  api.markUnread.mockReset().mockImplementation(async (ids: string[]) => {
    api.items = api.items.map((n) => (ids.includes(n.id) ? { ...n, read_at: null } : n));
    return { unread: api.items.filter((n) => !n.read_at).length };
  });
  api.remove.mockReset().mockImplementation(async (id: string) => {
    api.items = api.items.filter((n) => n.id !== id);
  });
  api.clear.mockReset().mockImplementation(async () => {
    api.items = [];
  });
});

// Radix menus open from the keyboard in jsdom (they listen for pointerdown, not click).
const openMenu = (button: HTMLElement) => fireEvent.keyDown(button, { key: "Enter" });

const show = (language: Language = "en") =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NotificationBell />
    </QueryClientProvider>,
    { language },
  );

describe("NotificationBell", () => {
  it("shows the unread count and splits new from earlier", async () => {
    api.items = [note("1", "milestone_alert", { days: 7 }), note("2", "daily_reminder", { streak: 3 }, true)];
    show();

    const bell = await screen.findByRole("button", { name: "Notifications, 1 unread" });
    fireEvent.click(bell);

    const fresh = await screen.findByRole("region", { name: "New" });
    expect(within(fresh).getByRole("link", { name: /7 days sober!/ })).toHaveAttribute("href", "/achievements");
    const earlier = screen.getByRole("region", { name: "Earlier" });
    expect(within(earlier).getByRole("link", { name: /Day 4: keep your streak going/ })).toHaveAttribute("href", "/check-in");
  });

  it("marks an item read when it's opened, and all with one button", async () => {
    api.items = [note("1", "milestone_alert", { days: 7 }), note("2", "coach_check_in", { critical: false })];
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));

    fireEvent.click(await screen.findByRole("button", { name: "Mark all read" }));
    await waitFor(() => expect(api.markRead).toHaveBeenCalledWith(undefined));
    expect(await screen.findByRole("button", { name: "Notifications" })).toBeInTheDocument();
  });

  it("opening one item marks only that one", async () => {
    api.items = [note("1", "milestone_alert", { days: 30 }), note("2", "daily_reminder", { streak: 0 })];
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));

    fireEvent.click(await screen.findByRole("link", { name: /30 days sober!/ }));
    await waitFor(() => expect(api.markRead).toHaveBeenCalledWith(["1"]));
  });

  it("marks one unread again, or removes it, from its menu", async () => {
    api.items = [note("1", "milestone_alert", { days: 7 }, true), note("2", "daily_reminder", { streak: 2 }, true)];
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Notifications" }));

    openMenu(await screen.findByRole("button", { name: "Options for 7 days sober!" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Mark as unread" }));
    await waitFor(() => expect(api.markUnread).toHaveBeenCalledWith(["1"]));
    expect(await screen.findByRole("button", { name: "Notifications, 1 unread" })).toBeInTheDocument();

    openMenu(screen.getByRole("button", { name: "Options for Time to check in" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith("2"));
    await waitFor(() => expect(screen.queryByText("Time to check in")).not.toBeInTheDocument());
  });

  it("asks before clearing all, and closes with its own button", async () => {
    api.items = [note("1", "milestone_alert", { days: 7 }), note("2", "coach_check_in", {})];
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));

    openMenu(await screen.findByRole("button", { name: "Notification options" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Clear all" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Clear all notifications?" });
    expect(api.clear).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole("button", { name: "Clear all" }));
    await waitFor(() => expect(api.clear).toHaveBeenCalled());
    expect(await screen.findByText("No notifications yet")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close notifications" }));
    await waitFor(() => expect(screen.queryByText("No notifications yet")).not.toBeInTheDocument());
  });

  it("points to the reminder settings when there's nothing yet", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Notifications" }));
    expect(await screen.findByText("No notifications yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Set up reminders" })).toHaveAttribute("href", "/settings#reminders");
  });

  it("speaks the member's language", async () => {
    api.items = [note("1", "weekly_report", { check_ins: 4, journal_entries: 2, streak: 9, mood: "hard" })];
    show("ta");
    fireEvent.click(await screen.findByRole("button", { name: "அறிவிப்புகள், 1 படிக்காதவை" }));
    expect(await screen.findByText("உங்கள் வாராந்திர அறிக்கை")).toBeInTheDocument();
    expect(screen.getByText(/செக் இன்கள்: 4 · டைரி பதிவுகள்: 2 · ஸ்ட்ரீக்: 9/)).toBeInTheDocument();
  });
});

describe("notificationText", () => {
  const t = (key: keyof typeof en) => en[key];

  it("words each type from its numbers", () => {
    expect(notificationText({ type: "daily_reminder", data: { streak: 0 } }, t).body).toBe(
      "A quick check-in starts your recovery day.",
    );
    expect(notificationText({ type: "milestone_alert", data: { days: 1 } }, t).title).toBe("Your first day sober!");
    expect(
      notificationText({ type: "weekly_report", data: { check_ins: 0, journal_entries: 0, streak: 0, mood: null } }, t).body,
    ).toBe("Check-ins: 0 · Journal entries: 0 · Streak: 0");
    expect(notificationText({ type: "coach_check_in", data: {} }, t).title).toBe("Your coach checked in");
  });

  it("treats odd numbers as zero", () => {
    expect(notificationText({ type: "daily_reminder", data: { streak: "lots" } }, t).body).toBe(
      "A quick check-in starts your recovery day.",
    );
  });
});

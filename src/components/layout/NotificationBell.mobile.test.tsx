import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { NotificationBell } from "./NotificationBell";

// A phone width: the bell opens a bottom sheet (#198), not the popover.
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => true }));
vi.mock("@guru/shared/api/notificationService", () => ({
  listNotifications: async () => ({ items: [], unread: 0 }),
  markNotificationsRead: async () => ({ unread: 0 }),
  markNotificationsUnread: async () => ({ unread: 0 }),
  removeNotification: async () => undefined,
  clearNotifications: async () => undefined,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-a" } }) }));

describe("NotificationBell on a phone", () => {
  it("opens the notifications as a bottom sheet", async () => {
    renderWithApp(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <NotificationBell />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));

    const sheet = await screen.findByRole("dialog", { name: "Notifications" });
    expect(sheet).toHaveAttribute("data-vaul-drawer");
    expect(sheet).toHaveAccessibleDescription("Reminders and updates from Guru. Tap one to open it.");
  });
});

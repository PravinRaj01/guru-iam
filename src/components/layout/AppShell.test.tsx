import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { AppShell } from "./AppShell";
import { PageHeader } from "./PageHeader";

vi.mock("@/components/AppBackground", () => ({ AppBackground: () => null }));
vi.mock("@guru/shared/api/notificationService", () => ({
  listNotifications: vi.fn(async () => ({ items: [], unread: 0 })),
  markNotificationsRead: vi.fn(async () => ({ unread: 0 })),
  markNotificationsUnread: vi.fn(async () => ({ unread: 0 })),
  removeNotification: vi.fn(async () => undefined),
  clearNotifications: vi.fn(async () => undefined),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-a" }, signOut: vi.fn() }) }));

beforeAll(() => {
  // next-themes (in the account menu) reads the device setting; jsdom has none.
  const noop = () => {};
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop }) as unknown as MediaQueryList;
});

const show = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <LanguageProvider>
          <TooltipProvider>
            <AppShell>
              <PageHeader title="Page" subtitle="What to do here." />
            </AppShell>
          </TooltipProvider>
        </LanguageProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("AppShell", () => {
  it("shows icons alone on the phone bar, still named, until labels are turned on (#195)", () => {
    localStorage.removeItem("guru_nav_labels");
    const { unmount } = show("/");
    const phone = screen.getAllByRole("navigation", { name: "Main sections" })[1];
    expect(within(phone).getByRole("link", { name: "Home" })).toBeInTheDocument();
    expect(within(phone).queryByText("Home")).not.toBeInTheDocument();
    unmount();

    localStorage.setItem("guru_nav_labels", "true");
    show("/");
    const labelled = screen.getAllByRole("navigation", { name: "Main sections" })[1];
    expect(within(labelled).getByText("Home")).toBeInTheDocument();
    localStorage.removeItem("guru_nav_labels");
  });
  it("shows the five sections in the top bar and the bottom bar", () => {
    show("/");
    const bars = screen.getAllByRole("navigation", { name: "Main sections" });
    expect(bars).toHaveLength(2);
    for (const bar of bars) {
      expect(within(bar).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
        "/",
        "/check-in",
        "/progress",
        "/ai-agent",
        "/community",
      ]);
    }
  });

  it("marks the current section in both bars", () => {
    show("/goals");
    const current = screen.getAllByRole("link", { current: "page" });
    // Recovery in the top bar, Recovery in the bottom bar, Goals in the tabs
    expect(current.map((a) => a.getAttribute("href"))).toEqual(["/check-in", "/goals", "/check-in"]);
  });

  it("shows the section's pages as tabs in the page header", () => {
    show("/journal");
    const tabs = screen.getByRole("navigation", { name: "Pages in this section" });
    expect(within(tabs).getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Check In",
      "Journal",
      "Goals",
      "Coping Tools",
    ]);
  });

  it("shows no tabs for a one-page section or for Settings", () => {
    show("/community");
    expect(screen.queryByRole("navigation", { name: "Pages in this section" })).toBeNull();
    screen.getByRole("heading", { name: "Page" });
    screen.getByText("What to do here.");
  });

  it("offers the account menu", () => {
    show("/settings");
    expect(screen.getByRole("button", { name: "Account menu" })).toBeInTheDocument();
    expect(screen.queryAllByRole("link", { current: "page" })).toHaveLength(0);
  });

  it("offers Install Guru in the account menu while not installed (#13)", async () => {
    show("/");
    fireEvent.keyDown(screen.getByRole("button", { name: "Account menu" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "Install Guru" })).toBeInTheDocument();
  });
});

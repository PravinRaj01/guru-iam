import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { format, startOfDay, subDays } from "date-fns";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import Progress from "./Progress";

const daysAgo = (n: number, hour = 10) => {
  const d = subDays(new Date(), n);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

const api = vi.hoisted(() => ({
  checkIns: [] as unknown[],
  logs: [] as unknown[],
  relapses: [] as unknown[],
  completions: [] as unknown[],
  checkInCalls: [] as { since?: string }[],
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-a" } }) }));
vi.mock("@guru/shared/api/recoveryService", () => ({
  listCheckIns: async (options: { since?: string }) => {
    api.checkInCalls.push(options);
    return api.checkIns;
  },
  listRelapses: async () => api.relapses,
}));
vi.mock("@guru/shared/api/wearablesService", () => ({ listBiometricLogs: async () => api.logs }));
vi.mock("@guru/shared/api/goalsService", () => ({ listGoalCompletions: async () => api.completions }));
vi.mock("@guru/shared/api/journalService", () => ({ listJournalEntries: async () => [] }));

// Recharts' ResponsiveContainer measures itself; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const show = (path = "/progress") =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Progress />
    </QueryClientProvider>,
    { path },
  );

const card = (label: string) => screen.getByText(label).closest("div.rounded-xl") as HTMLElement;

describe("Progress", () => {
  beforeEach(() => {
    api.checkIns = [
      { id: "c1", user_id: "user-a", mood: "Good", urge_intensity: 2, notes: "Calm day", created_at: daysAgo(1) },
      { id: "c2", user_id: "user-a", mood: "Great", urge_intensity: 6, notes: null, created_at: daysAgo(1, 20) },
      { id: "c3", user_id: "user-a", mood: "Okay", urge_intensity: 4, notes: null, created_at: daysAgo(3) },
    ];
    api.logs = [];
    api.relapses = [];
    api.completions = [{ id: "g", goal_id: "x", user_id: "user-a", completion_date: format(subDays(new Date(), 2), "yyyy-MM-dd"), created_at: null }];
    api.checkInCalls = [];
  });

  it("sums up the range in four cards", async () => {
    show();
    await waitFor(() => expect(within(card("Check-in days")).getByText("2")).toBeInTheDocument());
    expect(within(card("Check-in days")).getByText("of 30 days")).toBeInTheDocument();
    // (4 + 5 + 3) / 3 = 4
    expect(within(card("Average mood")).getByText("🙂 Good")).toBeInTheDocument();
    expect(within(card("Average urge")).getByText("4")).toBeInTheDocument();
    expect(within(card("Average urge")).getByText("Highest: 6/10")).toBeInTheDocument();
    expect(within(card("Goal days ticked")).getByText("1")).toBeInTheDocument();
  });

  it("switches the range and keeps it in the address", async () => {
    show("/progress?range=90d");
    expect(screen.getByRole("button", { name: "90 days" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "7 days" }));
    expect(screen.getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() =>
      expect(api.checkInCalls.some((o) => o.since === startOfDay(subDays(new Date(), 6)).toISOString())).toBe(true),
    );
  });

  it("shows mood and urges as a table on request", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Show as a table" }));
    const table = screen.getByRole("table", { name: "Mood and urges" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3); // header + two days
    // Yesterday: Good and Great average to 4.5, which reads as Great; urges 2 and 6 average to 4.
    expect(within(rows[1]).getByText("😊 Great")).toBeInTheDocument();
    expect(within(rows[1]).getByText("4/10")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show as charts" })).not.toHaveAttribute("aria-pressed");
  });

  it("points to Wearables when there are no health readings", async () => {
    show();
    expect(await screen.findByText("No health readings in this range")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Wearables" })).toHaveAttribute("href", "/wearables");
  });

  it("charts health readings once there are some", async () => {
    api.logs = [{ id: "l1", user_id: "user-a", sleep_hours: 7, heart_rate: 64, steps: 8000, logged_at: daysAgo(2), created_at: daysAgo(2) }];
    show();
    expect(await screen.findByText("Sleep (hours)")).toBeInTheDocument();
    expect(screen.getByText("Average: 7 h")).toBeInTheDocument();
    expect(screen.getByText("Average: 64 bpm")).toBeInTheDocument();
  });

  it("lists three setbacks, then all on request", async () => {
    api.relapses = [1, 5, 9, 20].map((n, i) => ({
      id: `r${i}`,
      user_id: "user-a",
      relapse_date: daysAgo(n),
      notes: i === 0 ? "Work party" : null,
      triggers: i === 0 ? ["stress"] : null,
      created_at: daysAgo(n),
    }));
    show();
    const more = await screen.findByRole("button", { name: "Show all (4)" });
    expect(screen.getByText("Work party")).toBeInTheDocument();
    const list = screen.getByText("Work party").closest("li")!.parentElement!;
    const setbacks = () => [...list.children];
    expect(setbacks()).toHaveLength(3);
    fireEvent.click(more);
    expect(setbacks()).toHaveLength(4);
  });

  it("opens a day's check-ins from the calendar", async () => {
    // Today, so the day is in the month the calendar opens on.
    api.checkIns = [{ id: "c0", user_id: "user-a", mood: "Good", urge_intensity: 2, notes: "Calm day", created_at: new Date().toISOString() }];
    show();
    const today = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" }).format(new Date());
    const day = await screen.findByRole("button", { name: `${today}: Check-in` });
    fireEvent.click(day);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Calm day")).toBeInTheDocument();
    expect(within(dialog).getByText(/Urge 2\/10/)).toBeInTheDocument();
  });
});

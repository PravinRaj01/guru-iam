import { fireEvent, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { subDays } from "date-fns";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import Dashboard from "./Dashboard";

const api = vi.hoisted(() => ({
  checkIns: [] as unknown[],
  copingUses: [] as unknown[],
  goals: [] as unknown[],
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-a" } }) }));
vi.mock("@/contexts/ChatHeadContext", () => ({ useChatHead: () => ({ openChat: vi.fn() }) }));
vi.mock("@/hooks/useSessionManager", () => ({ useSessionManager: () => {} }));
vi.mock("@/components/ProactiveIntervention", () => ({ default: () => null }));
vi.mock("@/components/LevelUpDialog", () => ({ default: () => null }));
vi.mock("@/components/ActivityFeed", () => ({ default: () => null }));
vi.mock("@/components/community/RecentCommunityCard", () => ({ default: () => null }));
vi.mock("@/components/community/ShareMilestoneDialog", () => ({ default: () => null }));
vi.mock("@/utils/shareMilestone", () => ({ shareMilestone: vi.fn() }));
vi.mock("@guru/shared/api/profileService", () => ({
  getMyProfile: async () => ({
    id: "user-a",
    pseudonym: "Tester",
    onboarding_completed: true,
    sobriety_start_date: new Date(Date.now() - 10 * 86_400_000 - 3_600_000).toISOString(),
    addiction_type: "alcohol",
    current_streak: 4,
    longest_streak: 9,
    level: 2,
    xp: 120,
    privacy_settings: null,
  }),
}));
vi.mock("@guru/shared/api/recoveryService", () => ({
  listCheckIns: async () => api.checkIns,
  listCopingUses: async () => api.copingUses,
}));
vi.mock("@guru/shared/api/wearablesService", () => ({ listBiometricLogs: async () => [] }));
vi.mock("@guru/shared/api/goalsService", () => ({
  listGoals: async () => api.goals,
  listGoalCompletions: async () => [],
}));
vi.mock("@guru/shared/api/aiService", () => ({
  getMotivation: async () => ({ message: "Keep going.", from_ai: false }),
  getMoodPatterns: async () =>
    api.checkIns.length
      ? { pattern: "Most common mood: Good", insight: "", trend: "positive", avgUrge: "3.0", totalCheckIns: api.checkIns.length }
      : { pattern: "Not enough data yet", insight: "", trend: "neutral" },
}));

const show = () =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Dashboard />
    </QueryClientProvider>,
  );

const card = (label: string) => screen.getByRole("heading", { name: label }).closest("div.rounded-xl") as HTMLElement;

describe("Dashboard", () => {
  beforeEach(() => {
    api.checkIns = [];
    api.goals = [];
    api.copingUses = [];
  });

  it("opens the crisis lines from the page header", async () => {
    show();

    fireEvent.click(await screen.findByRole("button", { name: "Get help now" }));
    const lines = await screen.findByRole("dialog", { name: "Talk to someone now" });
    expect(within(lines).getByRole("link", { name: /Befrienders KL/ })).toHaveAttribute("href", "tel:+60376272929");
  });

  it("ticks the coping step once an exercise is done today", async () => {
    api.copingUses = [{ id: "u1", tool: "breathing", name: null, created_at: new Date().toISOString() }];
    show();

    const plan = await screen.findByRole("region", { name: "Today's plan" });
    expect(await within(plan).findByText("1 of 3 done")).toBeInTheDocument();
    // A done step stays a plain line, marked done for screen readers.
    expect(within(plan).queryByRole("link", { name: /Do a coping exercise/ })).not.toBeInTheDocument();
    expect(within(plan).getByText(/Do a coping exercise/)).toHaveTextContent("(done)");
  });

  it("with a check-in today and one goal, says so and fills the plan", async () => {
    api.checkIns = [
      { id: "c1", user_id: "user-a", mood: "Good", urge_intensity: 3, notes: "Walked it off.", created_at: new Date().toISOString() },
      { id: "c2", user_id: "user-a", mood: "Okay", urge_intensity: 5, notes: null, created_at: subDays(new Date(), 1).toISOString() },
    ];
    api.goals = [{ id: "g1", title: "Walk 20 minutes", completed: false }];
    show();

    expect(await screen.findByText("Day 10 sober · checked in today")).toBeInTheDocument();
    expect(within(card("Mood")).getByText("🙂 Good")).toBeInTheDocument();
    expect(within(card("Mood")).getByRole("img", { name: "Trend: Okay to Good" })).toBeInTheDocument();
    expect(within(card("Check-in streak")).getByText("4")).toBeInTheDocument();
    expect(within(card("Goals today")).getByText("0 / 1")).toBeInTheDocument();
    expect(await within(card("Weekly pattern")).findByText("Easing")).toBeInTheDocument();

    const plan = await screen.findByRole("region", { name: "Today's plan" });
    expect(within(plan).getByText("1 of 3 done")).toBeInTheDocument();
    expect(within(plan).getByRole("link", { name: /Goal: Walk 20 minutes/ })).toHaveAttribute("href", "/goals");
    expect(within(plan).getByRole("link", { name: /Do a coping exercise/ })).toHaveAttribute("href", "/coping");

    fireEvent.click(screen.getByRole("button", { name: /: 🙂 Good$/ }));
    expect(screen.getByText(/Urge 3\/10/)).toBeInTheDocument();
    expect(screen.getByText("Walked it off.")).toBeInTheDocument();
  });

  it("keeps the cards and the plan while an older week loads", async () => {
    api.checkIns = [
      { id: "c1", user_id: "user-a", mood: "Good", urge_intensity: 3, notes: null, created_at: new Date().toISOString() },
    ];
    show();
    await screen.findByRole("region", { name: "Today's plan" });
    // Two weeks back is older than the 14 days already loaded, so the range widens.
    fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    // Still there straight after the click, before the wider range arrives.
    expect(screen.getByRole("region", { name: "Today's plan" })).toBeInTheDocument();
    expect(within(card("Mood")).getByText("🙂 Good")).toBeInTheDocument();
  });

  it("with no data, every card says how to fill it", async () => {
    show();
    expect(await screen.findByText("Day 10 sober · no check-in yet today")).toBeInTheDocument();
    expect(within(card("Sleep")).getByText("Connect Google Health to see your sleep.")).toBeInTheDocument();
    expect(within(card("Sleep")).getByRole("link", { name: "Connect" })).toHaveAttribute("href", "/wearables");
    expect(within(card("Mood")).getByRole("link", { name: "Check in" })).toHaveAttribute("href", "/check-in");
    expect(within(card("Check-in streak")).getByText("Check in today to start a streak.")).toBeInTheDocument();
    expect(within(card("Goals today")).getByRole("link", { name: "Add a goal" })).toHaveAttribute("href", "/goals");
    expect(await within(card("Weekly pattern")).findByText("Check in this week to see your pattern.")).toBeInTheDocument();
    const plan = await screen.findByRole("region", { name: "Today's plan" });
    expect(within(plan).getByText("0 of 3 done")).toBeInTheDocument();
    expect(within(plan).getByRole("link", { name: /Set your first goal/ })).toBeInTheDocument();
  });
});

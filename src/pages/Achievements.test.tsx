import { screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import Achievements from "./Achievements";

const catalogue = [
  { id: "a1", title: "First Step", description: "Complete your first check-in", icon: "Star", category: "check_in", requirements: { check_ins: 1 }, xp_reward: 10, created_at: null, earned_at: "2026-12-01T10:00:00Z" },
  { id: "a2", title: "Week Warrior", description: "7-day streak", icon: "Flame", category: "streak", requirements: { streak: 7 }, xp_reward: 50, created_at: null, earned_at: null },
  { id: "a3", title: "Reflection Pro", description: "Write 10 journal entries", icon: "BookMarked", category: "journal", requirements: { journal_entries: 10 }, xp_reward: 50, created_at: null, earned_at: null },
  { id: "a4", title: "Mystery", description: "Do something special", icon: "Unknown", category: "secret", requirements: { shares: 3 }, xp_reward: 5, created_at: null, earned_at: null },
];

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-a" } }) }));
vi.mock("@guru/shared/api/profileService", () => ({
  // Level 2 starts at 200 XP and the step to level 3 is 300.
  getMyProfile: async () => ({ id: "user-a", xp: 260, level: 2 }),
  updateMyProfile: async () => ({}),
}));
vi.mock("@guru/shared/api/goalsService", () => ({
  evaluateAchievements: async () => [],
  listAchievements: async () => catalogue,
  getAchievementProgress: async () => ({ check_ins: 4, completed_goals: 0, journal_entries: 1, days_sober: 12, streak: 5 }),
}));

const show = () =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Achievements />
    </QueryClientProvider>,
  );

describe("Achievements", () => {
  it("shows the level, XP to the next level and how many are earned", async () => {
    show();
    expect(await screen.findByText("Level 2")).toBeInTheDocument();
    expect(screen.getByText("60 of 300 XP")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "60 of 300 XP" })).toBeInTheDocument();
    expect(screen.getByText("240 XP to level 3")).toBeInTheDocument();
    expect(await screen.findByText("1 of 4 earned")).toBeInTheDocument();
  });

  it("points to the locked achievement closest to done", async () => {
    show();
    const next = (await screen.findByText("Next up")).parentElement!;
    // Streak 5 of 7 beats journal 1 of 10.
    expect(await within(next).findByText("Week Warrior")).toBeInTheDocument();
    expect(within(next).getByText("Check in 7 days in a row")).toBeInTheDocument();
    expect(within(next).getByText("5 of 7")).toBeInTheDocument();
  });

  it("groups by category; locked ones say what earns them and how close you are", async () => {
    show();
    const checkIns = (await screen.findByRole("heading", { name: "Check-ins" })).closest("section")!;
    expect(within(checkIns).getByText("1 of 1 earned")).toBeInTheDocument();
    expect(within(checkIns).getByText("Your first check-in")).toBeInTheDocument();
    expect(within(checkIns).getByText(/^Earned /)).toBeInTheDocument();

    const journal = screen.getByRole("heading", { name: "Journal" }).closest("section")!;
    expect(within(journal).getByText("Write 10 journal entries")).toBeInTheDocument();
    expect(within(journal).getByText("1 of 10")).toBeInTheDocument();
    expect(within(journal).getByText("Not earned yet")).toHaveClass("sr-only");

    // A category and rule the page doesn't know: grouped under Other, with the catalogue's own text.
    const other = screen.getByRole("heading", { name: "Other" }).closest("section")!;
    expect(within(other).getByText("Do something special")).toBeInTheDocument();
  });
});

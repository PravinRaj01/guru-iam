import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { addDays, format, subDays } from "date-fns";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import Goals from "./Goals";

const start = subDays(new Date(), 3).toISOString();
const day = (n: number) => format(addDays(new Date(start), n - 1), "yyyy-MM-dd");

const goal = (over: Record<string, unknown> = {}) => ({
  id: "g1",
  user_id: "user-a",
  title: "Walk every day",
  description: "Twenty minutes",
  target_days: 10,
  completed: false,
  created_at: start,
  start_date: start,
  end_date: addDays(new Date(start), 10).toISOString(),
  progress: null,
  ...over,
});

const api = vi.hoisted(() => ({
  goals: [] as unknown[],
  completions: [] as unknown[],
  fail: false,
  calls: [] as unknown[][],
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-a" } }) }));
vi.mock("@/components/goals/AISuggestDialog", () => ({ default: () => null }));
vi.mock("@/services/goalsService", () => ({
  listGoals: async () => {
    if (api.fail) throw new Error("down");
    return api.goals;
  },
  listGoalCompletions: async () => api.completions,
  createGoal: async (body: unknown) => {
    api.calls.push(["create", body]);
    return body;
  },
  updateGoal: async (id: string, body: unknown) => {
    api.calls.push(["update", id, body]);
    return body;
  },
  deleteGoal: async (id: string) => {
    api.calls.push(["delete", id]);
  },
  completeGoalDay: async (id: string, date: string) => {
    api.calls.push(["complete", id, date]);
    return {};
  },
  undoGoalDay: async (id: string, date: string) => {
    api.calls.push(["undo", id, date]);
  },
}));

const show = () =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Goals />
    </QueryClientProvider>,
  );

describe("Goals", () => {
  beforeEach(() => {
    api.goals = [];
    api.completions = [];
    api.fail = false;
    api.calls = [];
  });

  it("shows an empty state that opens the form", async () => {
    show();
    expect(await screen.findByText("No active goals")).toBeInTheDocument();
    expect(screen.queryByLabelText("Goal Title")).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Write a new goal" })[0]);
    expect(screen.getByLabelText("Goal Title")).toBeInTheDocument();
  });

  it("shows an error with a retry when goals fail to load", async () => {
    api.fail = true;
    show();
    expect(await screen.findByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("shows progress and ticks days on and off", async () => {
    api.goals = [goal()];
    api.completions = [{ id: "c1", goal_id: "g1", user_id: "user-a", completion_date: day(1), created_at: null }];
    show();

    expect(await screen.findByText("Walk every day")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "10% done" })).toHaveAttribute("aria-valuenow", "10");
    expect(screen.getByText(/1 of 10 days/)).toBeInTheDocument();

    const days = screen.getAllByRole("button", { name: /^Day \d+,/ });
    expect(days).toHaveLength(10);
    expect(days[0]).toHaveAttribute("aria-pressed", "true");
    expect(days[1]).toHaveAttribute("aria-pressed", "false");
    expect(days[9]).toBeDisabled();

    fireEvent.click(days[1]);
    fireEvent.click(days[0]);
    await waitFor(() =>
      expect(api.calls).toEqual([
        ["complete", "g1", day(2)],
        ["undo", "g1", day(1)],
      ]),
    );
  });

  it("saves a new goal from the form", async () => {
    show();
    await screen.findByText("No active goals");
    fireEvent.click(screen.getAllByRole("button", { name: "Write a new goal" })[0]);
    fireEvent.change(screen.getByLabelText("Goal Title"), { target: { value: "No drinks this week" } });
    fireEvent.click(screen.getByRole("button", { name: "Save goal and add to Active" }));
    await waitFor(() => expect(api.calls[0]?.[0]).toBe("create"));
    expect(api.calls[0][1]).toMatchObject({ title: "No drinks this week", target_days: null });
  });

  it("keeps completed goals folded away until asked, and can reopen one", async () => {
    api.goals = [goal(), goal({ id: "g2", title: "Finished one", completed: true })];
    show();

    const toggle = await screen.findByRole("button", { name: "Show completed (1)" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Finished one")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    const item = screen.getByText("Finished one").closest("li")!;
    fireEvent.click(within(item).getByRole("button", { name: "Reopen" }));
    await waitFor(() => expect(api.calls).toEqual([["update", "g2", { completed: false }]]));
  });
});

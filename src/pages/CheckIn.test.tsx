import { fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { subDays } from "date-fns";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import CheckIn from "./CheckIn";

const api = vi.hoisted(() => ({
  latest: [] as unknown[],
  created: [] as unknown[],
  navigate: [] as string[],
  profileFails: false,
}));

vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => (to: string) => api.navigate.push(to),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-a" } }) }));
vi.mock("@guru/shared/api/profileService", () => ({
  getMyProfile: async () => {
    if (api.profileFails) throw new Error("offline");
    return { id: "user-a", current_streak: 4, longest_streak: 9 };
  },
}));
vi.mock("@guru/shared/api/recoveryService", () => ({
  listCheckIns: async () => api.latest,
  createCheckIn: async (body: unknown) => {
    api.created.push(body);
    return { xp_awarded: 15, streak_bonus: 5, current_streak: 5, longest_streak: 9 };
  },
}));

// Radix's slider measures itself; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const show = (client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => {
  renderWithApp(
    <QueryClientProvider client={client}>
      <CheckIn />
    </QueryClientProvider>,
  );
  return client;
};

describe("CheckIn", () => {
  beforeEach(() => {
    api.latest = [];
    api.created = [];
    api.navigate = [];
    api.profileFails = false;
  });

  it("says when the streak can't be loaded instead of calling it broken", async () => {
    api.profileFails = true;
    show();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("needs a mood before step 2, then saves and goes back to Today", async () => {
    const client = show();
    const invalidate = vi.spyOn(client, "invalidateQueries");

    expect(screen.getByText("Step 1 of 3")).toBeInTheDocument();
    const next = screen.getByRole("button", { name: "Next: urges" });
    expect(next).toBeDisabled();

    fireEvent.click(screen.getByRole("radio", { name: /Good/ }));
    fireEvent.click(next);
    expect(screen.getByText("Step 2 of 3")).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Urge Intensity" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next: notes" }));
    expect(screen.getByText("Step 3 of 3")).toBeInTheDocument();
    expect(screen.getByText("Good · urges 0/10")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Notes (optional)"), { target: { value: "  Walked it off.  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save check-in and go to Today" }));

    await waitFor(() => expect(api.navigate).toEqual(["/"]));
    expect(api.created).toEqual([{ mood: "Good", urge_intensity: 0, notes: "Walked it off." }]);
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey?.[0]);
    // The server may award XP and achievements with the check-in (#13).
    expect(keys).toEqual(
      expect.arrayContaining(["profile", "dashboard", "mood-patterns", "check-ins", "achievements", "achievement-progress"]),
    );
  });

  it("Back keeps the answers already given", () => {
    show();
    fireEvent.click(screen.getByRole("radio", { name: /Struggling/ }));
    fireEvent.click(screen.getByRole("button", { name: "Next: urges" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("radio", { name: /Struggling/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Next: urges" })).toBeEnabled();
  });

  it("says when today already has a check-in", async () => {
    api.latest = [{ id: "c1", mood: "Good", created_at: new Date().toISOString() }];
    show();
    expect(await screen.findByText(/You checked in today at/)).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
  });

  it("shows a streak of 0 once a day was missed", async () => {
    api.latest = [{ id: "c1", mood: "Good", created_at: subDays(new Date(), 3).toISOString() }];
    show();
    expect(await screen.findByText("Check in today to start a new streak.")).toBeInTheDocument();
    expect(screen.getByText("0")).toBeInTheDocument();
    expect(screen.getByText("Best: 9 days")).toBeInTheDocument();
  });
});

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { subDays } from "date-fns";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { RecoveryHero } from "./RecoveryHero";

const shareMilestone = vi.fn(async (..._args: unknown[]) => ({ success: true }));
vi.mock("@/utils/shareMilestone", () => ({ shareMilestone: (...args: unknown[]) => shareMilestone(...args) }));
vi.mock("@guru/shared/api/aiService", () => ({ getMotivation: async () => ({ message: "One day at a time.", from_ai: false }) }));
vi.mock("@/components/community/ShareMilestoneDialog", () => ({ default: () => null }));
const createRelapse = vi.fn(async () => ({}));
vi.mock("@guru/shared/api/recoveryService", () => ({ createRelapse: () => createRelapse() }));
const updateMyProfile = vi.fn();
vi.mock("@guru/shared/api/profileService", () => ({ updateMyProfile: (...a: unknown[]) => updateMyProfile(...a) }));

const show = (daysAgo: number, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
  renderWithApp(
    <QueryClientProvider client={client}>
      <RecoveryHero userId="user-a" startDate={subDays(new Date(), daysAgo).toISOString()} addictionType="alcohol" shareAnonymously onRelapseRecorded={() => {}} />
    </QueryClientProvider>,
  );

describe("RecoveryHero", () => {

  it("shows the days and the climb to the next milestone", async () => {
    show(10);
    expect(screen.getByRole("heading", { name: "Days Sober" })).toBeInTheDocument();
    expect(screen.getByText("10")).toBeInTheDocument();
    expect(screen.getByText("Next: 1 Month")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "20 days to go" })).toHaveAttribute("aria-valuenow", "3");
    expect(await screen.findByText("One day at a time.")).toBeInTheDocument();
    expect(shareMilestone).not.toHaveBeenCalled();
  });

  it("shares a milestone once, however often the page renders (#147)", async () => {
    const first = show(7);
    await waitFor(() => expect(shareMilestone).toHaveBeenCalledTimes(1));
    expect(shareMilestone).toHaveBeenCalledWith(7, true);
    first.unmount();
    show(7);
    await screen.findByText("One day at a time.");
    expect(shareMilestone).toHaveBeenCalledTimes(1);
  });

  it("tries a refused milestone share again on the next visit (#145)", async () => {
    localStorage.clear();
    shareMilestone.mockClear();
    shareMilestone.mockResolvedValueOnce({ success: false });
    const first = show(30);
    await waitFor(() => expect(shareMilestone).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(localStorage.getItem("guru_milestone_shared:user-a:30")).toBeNull());
    first.unmount();
    show(30);
    await waitFor(() => expect(shareMilestone).toHaveBeenCalledTimes(2));
  });

  it("keeps the relapse action quiet but there", () => {
    show(3);
    expect(screen.getByRole("button", { name: "I Relapsed" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Share Milestone" })).toBeInTheDocument();
  });

  it("records a relapse in one save and refreshes every screen with the count (#13)", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, "invalidateQueries");
    show(3, client);

    fireEvent.click(screen.getByRole("button", { name: "I Relapsed" }));
    fireEvent.click(await screen.findByRole("button", { name: "Record Relapse" }));

    await waitFor(() => expect(createRelapse).toHaveBeenCalledTimes(1));
    // The server restarts the count itself; no second call that could fail on its own.
    expect(updateMyProfile).not.toHaveBeenCalled();
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey?.[0]);
    expect(keys).toEqual(expect.arrayContaining(["profile", "dashboard", "relapses", "achievement-progress"]));
  });
});

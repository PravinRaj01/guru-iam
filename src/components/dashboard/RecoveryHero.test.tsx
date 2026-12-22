import { screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { subDays } from "date-fns";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { RecoveryHero } from "./RecoveryHero";

const shareMilestone = vi.fn();
vi.mock("@/utils/shareMilestone", () => ({ shareMilestone: (...args: unknown[]) => shareMilestone(...args) }));
vi.mock("@/services/aiService", () => ({ getMotivation: async () => ({ message: "One day at a time.", from_ai: false }) }));
vi.mock("@/components/community/ShareMilestoneDialog", () => ({ default: () => null }));

const show = (daysAgo: number) =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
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

  it("keeps the relapse action quiet but there", () => {
    show(3);
    expect(screen.getByRole("button", { name: "I Relapsed" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Share Milestone" })).toBeInTheDocument();
  });
});

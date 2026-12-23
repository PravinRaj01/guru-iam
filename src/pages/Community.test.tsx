import { fireEvent, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import * as community from "@guru/shared/api/communityService";
import Community from "./Community";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-a" } }) }));
vi.mock("@guru/shared/api/profileService", () => ({ getMyProfile: async () => ({ id: "user-a", sobriety_start_date: null }) }));
vi.mock("@/components/community/ShareMilestoneDialog", () => ({
  default: ({ open }: { open: boolean }) => (open ? <div role="dialog">Share dialog</div> : null),
}));
vi.mock("@/components/community/MilestoneCard", () => ({ default: ({ milestone }: { milestone: string }) => <article>{milestone}</article> }));
vi.mock("@guru/shared/api/communityService", () => ({
  COMMUNITY_POLL_MS: 15_000,
  CELEBRATIONS: ["milestone", "goal_completed"],
  listPosts: vi.fn(),
  getCommunityStats: async () => ({ total_members: 1240, online_members: 7, milestones_this_week: 18, loves_this_week: 96, comments_this_week: 31 }),
  sendHeartbeat: async () => undefined,
}));

const show = () =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Community />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.mocked(community.listPosts).mockResolvedValue([]);
});

describe("Community", () => {
  it("shows this week's numbers as a row instead of a dialog", async () => {
    show();
    const stats = screen.getByRole("region", { name: "The community this week" });
    expect(await within(stats).findByText("1,240")).toBeInTheDocument();
    expect(within(stats).getByText("Members")).toBeInTheDocument();
    expect(within(stats).getByText("96")).toBeInTheDocument();
    expect(within(stats).getByText("7 online now")).toBeInTheDocument();
  });

  it("shares a milestone from the header", async () => {
    show();
    fireEvent.click(screen.getAllByRole("button", { name: "Share a milestone" })[0]);
    expect(screen.getByRole("dialog")).toHaveTextContent("Share dialog");
  });

  it("gives each tab its own empty state and action", async () => {
    show();
    expect(await screen.findByText("No milestones yet")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Mine" }));
    expect(await screen.findByText("You haven't shared any milestones")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Share your first milestone" })).toBeInTheDocument();
    expect(community.listPosts).toHaveBeenLastCalledWith(expect.objectContaining({ mine: true }));

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Popular" }));
    expect(await screen.findByText("No popular posts yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See the latest milestones" }));
    expect(screen.getByRole("tab", { name: "Latest" })).toHaveAttribute("aria-selected", "true");
  });

  it("sorts popular posts by loves or comments", async () => {
    vi.mocked(community.listPosts).mockResolvedValue([{ id: "p1", message: "30 days today" }] as never);
    show();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Popular" }));
    expect(await screen.findByText("30 days today")).toBeInTheDocument();
    expect(community.listPosts).toHaveBeenLastCalledWith(expect.objectContaining({ sort: "loves" }));
    fireEvent.click(screen.getByRole("button", { name: "Most comments" }));
    expect(await screen.findByRole("button", { name: "Most comments", pressed: true })).toBeInTheDocument();
    expect(community.listPosts).toHaveBeenLastCalledWith(expect.objectContaining({ sort: "comments" }));
  });
});

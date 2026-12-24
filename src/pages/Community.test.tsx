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
vi.mock("@guru/shared/api/communityService", async (original) => ({
  ...(await original<typeof import("@guru/shared/api/communityService")>()),
  listPosts: vi.fn(),
  countNewPosts: vi.fn(),
  getCommunityStats: async () => ({ total_members: 1240, online_members: 7, milestones_this_week: 18, loves_this_week: 96, comments_this_week: 31 }),
  sendHeartbeat: async () => undefined,
}));

const post = (n: number) =>
  ({ id: `p${n}`, message: `Post ${n}`, created_at: new Date(Date.UTC(2026, 11, 1, 0, 0, 60 - n)).toISOString() }) as never;

const show = () =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Community />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.mocked(community.listPosts).mockReset().mockResolvedValue([]);
  vi.mocked(community.countNewPosts).mockReset().mockResolvedValue(0);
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

  it("shows older posts a page at a time (#290)", async () => {
    vi.mocked(community.listPosts)
      .mockResolvedValueOnce(Array.from({ length: 20 }, (_, n) => post(n)))
      .mockResolvedValueOnce([post(20), post(21)]);
    show();

    fireEvent.click(await screen.findByRole("button", { name: "Show older posts" }));

    expect(await screen.findByText("Post 21")).toBeInTheDocument();
    expect(community.listPosts).toHaveBeenLastCalledWith(expect.objectContaining({ after: "p19", limit: 20 }));
    expect(screen.queryByRole("button", { name: "Show older posts" })).not.toBeInTheDocument();
    expect(screen.getByText("You've seen every post")).toBeInTheDocument();
  });

  it("offers the new posts instead of reloading the feed (#291)", async () => {
    vi.mocked(community.listPosts).mockResolvedValueOnce([post(1)]).mockResolvedValue([post(0), post(1)]);
    vi.mocked(community.countNewPosts).mockResolvedValueOnce(1);
    window.scrollTo = vi.fn();
    show();

    fireEvent.click(await screen.findByRole("button", { name: "1 new post" }));

    expect(await screen.findByText("Post 0")).toBeInTheDocument();
    expect(community.countNewPosts).toHaveBeenCalledWith(expect.objectContaining({ since: (post(1) as { created_at: string }).created_at }));
  });
});

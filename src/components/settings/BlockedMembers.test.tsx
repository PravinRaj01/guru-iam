import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { listBlocks, unblock } from "@guru/shared/api/communityService";
import { BlockedMembers } from "./BlockedMembers";

vi.mock("@guru/shared/api/communityService", async (original) => ({
  ...(await original<typeof import("@guru/shared/api/communityService")>()),
  listBlocks: vi.fn(),
  unblock: vi.fn().mockResolvedValue(undefined),
}));

const show = () =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BlockedMembers />
    </QueryClientProvider>,
  );

describe("BlockedMembers (#289)", () => {
  it("lists blocked members, anonymous ones without a name, and unblocks", async () => {
    vi.mocked(listBlocks).mockResolvedValue([
      { id: "b1", pseudonym: "Lou", created_at: "2026-12-20T10:00:00Z" },
      { id: "b2", pseudonym: null, created_at: "2026-12-21T10:00:00Z" },
    ]);
    const user = userEvent.setup();
    show();

    expect(await screen.findByText("Lou")).toBeInTheDocument();
    expect(screen.getByText("Anonymous member")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Unblock Lou" }));
    await waitFor(() => expect(unblock).toHaveBeenCalledWith("b1"));
  });

  it("says how to block when the list is empty", async () => {
    vi.mocked(listBlocks).mockResolvedValue([]);
    show();
    expect(await screen.findByText(/You haven't blocked anyone/)).toBeInTheDocument();
  });
});

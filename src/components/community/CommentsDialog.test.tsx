import { fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/services/apiClient";
import { renderWithApp } from "@/test/renderWithApp";
import { addComment } from "@guru/shared/api/communityService";
import CommentsDialog from "./CommentsDialog";

vi.mock("@guru/shared/api/communityService", async (original) => ({
  ...(await original<typeof import("@guru/shared/api/communityService")>()),
  addComment: vi.fn(),
  deleteComment: vi.fn(),
  listComments: vi.fn().mockResolvedValue([]),
}));

describe("CommentsDialog", () => {
  it("shows the helplines before a comment that sounds like a crisis (#288)", async () => {
    vi.mocked(addComment)
      .mockRejectedValueOnce(new ApiError(409, { code: "crisis", message: "…" }, "held"))
      .mockResolvedValueOnce({} as never);
    renderWithApp(
      <QueryClientProvider client={new QueryClient()}>
        <CommentsDialog open onClose={() => {}} interactionId="post-1" />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "I want to die" } });
    fireEvent.submit(screen.getByRole("textbox").closest("form")!);

    expect(await screen.findByText("Before you post")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Befrienders/ })).toHaveAttribute("href", expect.stringMatching(/^tel:/));
    expect(addComment).toHaveBeenLastCalledWith("post-1", "I want to die", false);

    fireEvent.click(screen.getByRole("button", { name: "Post anyway" }));
    await waitFor(() => expect(addComment).toHaveBeenLastCalledWith("post-1", "I want to die", true));
  });
});

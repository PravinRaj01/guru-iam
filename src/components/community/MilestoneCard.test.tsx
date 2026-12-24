import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { blockAuthor, reportPost } from "@guru/shared/api/communityService";
import MilestoneCard from "./MilestoneCard";

vi.mock("@guru/shared/api/communityService", async (original) => ({
  ...(await original<typeof import("@guru/shared/api/communityService")>()),
  deletePost: vi.fn(),
  lovePost: vi.fn(),
  unlovePost: vi.fn(),
  reportPost: vi.fn().mockResolvedValue(undefined),
  blockAuthor: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("./CommentsDialog", () => ({ default: () => null }));
vi.mock("./EditMilestoneDialog", () => ({ default: () => null }));

afterEach(() => localStorage.clear());

const show = (language: "en" | "ms" | "ta", milestone: string, isMine = true) =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient()}>
      <MilestoneCard
        interactionId="post-1"
        milestone={milestone}
        createdAt={new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()}
        isAnonymous
        loveCount={0}
        commentCount={0}
        lovedByMe={false}
        isMine={isMine}
      />
    </QueryClientProvider>,
    { language },
  );

describe("MilestoneCard", () => {
  it("reads in Tamil, its tier and time included", () => {
    show("ta", "30 நாட்கள் நிதானம்!");
    expect(screen.getByText("பெயரில்லா வீரர்")).toBeInTheDocument();
    expect(screen.getByText("30 நாட்கள்")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "அன்பு" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "கருத்து" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "பதிவு விருப்பங்கள்" })).toBeInTheDocument();
    expect(screen.queryByText(/ago/)).not.toBeInTheDocument();
  });

  it("finds the tier in a post written in Malay", () => {
    show("ms", "90 hari bebas!");
    expect(screen.getByText("90 Hari")).toBeInTheDocument();
    expect(screen.getByText("Pejuang Tanpa Nama")).toBeInTheDocument();
  });

  it("reports someone else's post with a reason (#289)", async () => {
    const user = userEvent.setup();
    show("en", "7 days sober!", false);
    await user.click(screen.getByRole("button", { name: "Post options" }));
    expect(screen.queryByRole("menuitem", { name: /Edit/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: /Report/ }));

    const send = screen.getByRole("button", { name: "Send report" });
    expect(send).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: /Spam or selling/ }));
    await user.type(screen.getByLabelText(/Anything to add/), "selling things");
    await user.click(send);
    await waitFor(() => expect(reportPost).toHaveBeenCalledWith("post-1", { reason: "spam", details: "selling things" }));
  });

  it("blocks the writer only after confirming (#289)", async () => {
    const user = userEvent.setup();
    show("en", "7 days sober!", false);
    await user.click(screen.getByRole("button", { name: "Post options" }));
    await user.click(screen.getByRole("menuitem", { name: /Block member/ }));
    expect(screen.getByText("Block this member?")).toBeInTheDocument();
    expect(blockAuthor).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Block" }));
    await waitFor(() => expect(blockAuthor).toHaveBeenCalledWith({ postId: "post-1" }));
  });
});

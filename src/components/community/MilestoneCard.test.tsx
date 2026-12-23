import { screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import MilestoneCard from "./MilestoneCard";

vi.mock("@guru/shared/api/communityService", () => ({
  deletePost: vi.fn(),
  lovePost: vi.fn(),
  unlovePost: vi.fn(),
}));
vi.mock("./CommentsDialog", () => ({ default: () => null }));
vi.mock("./EditMilestoneDialog", () => ({ default: () => null }));

afterEach(() => localStorage.clear());

const show = (language: "en" | "ms" | "ta", milestone: string) =>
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
        isMine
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
});

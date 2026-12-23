import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/services/apiClient";
import { renderWithApp } from "@/test/renderWithApp";
import { EmailConfirmBanner } from "./EmailConfirmBanner";

const resendConfirmation = vi.fn();
const refreshUser = vi.fn();
let user: { id: string; email: string; needs_email_confirmation?: boolean } | null = null;
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user, refreshUser }) }));
vi.mock("@guru/shared/api/authService", () => ({
  auth: { getUser: async () => ({ data: { user: null }, error: null }) },
  resendConfirmation: () => resendConfirmation() }));

beforeEach(() => {
  sessionStorage.clear();
  resendConfirmation.mockReset();
  refreshUser.mockReset();
  user = { id: "user-a", email: "member@example.com", needs_email_confirmation: true };
});

describe("EmailConfirmBanner (#145)", () => {
  it("stays away once the email is confirmed", () => {
    user = { id: "user-a", email: "member@example.com", needs_email_confirmation: false };
    renderWithApp(<EmailConfirmBanner />);
    expect(screen.queryByRole("region", { name: "Email confirmation" })).not.toBeInTheDocument();
  });

  it("says what confirming unlocks and where the link went", () => {
    renderWithApp(<EmailConfirmBanner />);
    expect(screen.getByRole("region", { name: "Email confirmation" })).toHaveTextContent(
      "Confirm your email to post in the community. We sent a link to member@example.com.",
    );
    expect(refreshUser).toHaveBeenCalled(); // picks up a confirmation made elsewhere
  });

  it("sends the link again and says when that's been asked too often", async () => {
    resendConfirmation.mockRejectedValueOnce(new ApiError(429, "Too many", "Too many"));
    renderWithApp(<EmailConfirmBanner />);
    fireEvent.click(screen.getByRole("button", { name: "Send again" }));
    expect(await screen.findByText("You've asked a few times. Try again in 15 minutes.")).toBeInTheDocument();
  });

  it("can be hidden for the rest of the visit", () => {
    renderWithApp(<EmailConfirmBanner />);
    fireEvent.click(screen.getByRole("button", { name: "Hide until next visit" }));
    expect(screen.queryByRole("region", { name: "Email confirmation" })).not.toBeInTheDocument();
    expect(sessionStorage.getItem("guru_confirm_banner_hidden")).toBe("1");
  });
});

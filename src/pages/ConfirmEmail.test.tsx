import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/services/apiClient";
import { renderWithApp } from "@/test/renderWithApp";
import ConfirmEmail from "./ConfirmEmail";

const confirmEmail = vi.fn();
const resendConfirmation = vi.fn();
const refreshUser = vi.fn();
let user: { id: string } | null = null;
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user, refreshUser }) }));
vi.mock("@guru/shared/api/authService", () => ({
  auth: { getUser: async () => ({ data: { user: null }, error: null }) },
  confirmEmail: (token: string) => confirmEmail(token),
  resendConfirmation: () => resendConfirmation(),
}));

beforeEach(() => {
  confirmEmail.mockReset();
  resendConfirmation.mockReset();
  refreshUser.mockReset();
  user = null;
});

describe("ConfirmEmail (#145)", () => {
  it("confirms once and points a signed-in member to the community", async () => {
    user = { id: "user-a" };
    confirmEmail.mockResolvedValue(undefined);
    renderWithApp(<ConfirmEmail />, { path: "/confirm-email?token=t1" });
    expect(await screen.findByRole("heading", { name: "Email confirmed" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to the community" })).toHaveAttribute("href", "/community");
    expect(confirmEmail).toHaveBeenCalledTimes(1);
    expect(refreshUser).toHaveBeenCalled();
  });

  it("asks someone signed out to sign in after confirming", async () => {
    confirmEmail.mockResolvedValue(undefined);
    renderWithApp(<ConfirmEmail />, { path: "/confirm-email?token=t2" });
    expect(await screen.findByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/auth");
  });

  it("lets a signed-in member send a new link when this one has expired", async () => {
    user = { id: "user-a" };
    confirmEmail.mockRejectedValue(new ApiError(400, "expired", "Bad Request"));
    resendConfirmation.mockResolvedValue(undefined);
    renderWithApp(<ConfirmEmail />, { path: "/confirm-email?token=t3" });
    expect(await screen.findByRole("heading", { name: "This link has expired" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send a new link" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Sent. Check your inbox.");
  });

  it("treats a page without a token as an expired link", () => {
    renderWithApp(<ConfirmEmail />, { path: "/confirm-email", language: "ta" });
    expect(screen.getByRole("heading", { name: "இந்த இணைப்பு காலாவதியாகிவிட்டது" })).toBeInTheDocument();
    expect(confirmEmail).not.toHaveBeenCalled();
  });
});

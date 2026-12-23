import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/services/apiClient";
import { renderWithApp } from "@/test/renderWithApp";
import ResetPassword from "./ResetPassword";

const resetPassword = vi.fn();
const requestPasswordReset = vi.fn();
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ resetPassword }) }));
vi.mock("@guru/shared/api/authService", () => ({
  auth: { getUser: async () => ({ data: { user: null }, error: null }) },
  requestPasswordReset: (email: string) => requestPasswordReset(email) }));
vi.mock("@/hooks/useSessionManager", () => ({ setSessionInfo: vi.fn() }));
const navigate = vi.fn();
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => navigate,
}));

const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  resetPassword.mockReset();
  requestPasswordReset.mockReset();
});

describe("ResetPassword (#145)", () => {
  it("sends a link and says where it went, whether or not the account exists", async () => {
    requestPasswordReset.mockResolvedValue(undefined);
    renderWithApp(<ResetPassword />, { path: "/reset-password" });
    fill("Email", " member@example.com ");
    fireEvent.click(screen.getByRole("button", { name: "Email me a reset link" }));
    expect(await screen.findByRole("heading", { name: "Check your inbox" })).toBeInTheDocument();
    expect(requestPasswordReset).toHaveBeenCalledWith("member@example.com");
    expect(screen.getByText(/If member@example.com has a Guru account/)).toBeInTheDocument();
  });

  it("says when reset by email isn't set up", async () => {
    requestPasswordReset.mockRejectedValue(new ApiError(503, "Email isn't set up", "Unavailable"));
    renderWithApp(<ResetPassword />, { path: "/reset-password" });
    fill("Email", "member@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Email me a reset link" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Password reset by email isn't set up yet.");
  });

  it("sets the new password from the link and opens the app", async () => {
    resetPassword.mockResolvedValue({ id: "user-a" });
    renderWithApp(<ResetPassword />, { path: "/reset-password?token=abc" });
    expect(screen.getByRole("heading", { name: "Choose a new password" })).toBeInTheDocument();
    fill("New password", "a-long-password");
    fill("Confirm password", "a-long-password");
    fireEvent.click(screen.getByRole("button", { name: "Save password and sign in" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/", { replace: true }));
    expect(resetPassword).toHaveBeenCalledWith("abc", "a-long-password");
  });

  it("checks the length and that the two passwords match before sending", () => {
    renderWithApp(<ResetPassword />, { path: "/reset-password?token=abc" });
    fill("New password", "short");
    fireEvent.click(screen.getByRole("button", { name: "Save password and sign in" }));
    expect(screen.getByLabelText("New password")).toHaveAccessibleDescription(/at least 8/i);
    fill("New password", "a-long-password");
    fill("Confirm password", "a-different-one");
    fireEvent.click(screen.getByRole("button", { name: "Save password and sign in" }));
    expect(screen.getByLabelText("Confirm password")).toHaveAccessibleDescription("The passwords don't match.");
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it("offers a new link when this one has expired", async () => {
    resetPassword.mockRejectedValue(new ApiError(400, "expired", "Bad Request"));
    renderWithApp(<ResetPassword />, { path: "/reset-password?token=old", language: "ms" });
    fill("Kata laluan baharu", "a-long-password");
    fill("Sahkan kata laluan", "a-long-password");
    fireEvent.click(screen.getByRole("button", { name: "Simpan kata laluan dan log masuk" }));
    expect(await screen.findByRole("heading", { name: "Pautan ini telah tamat tempoh" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Hantar pautan baharu" })).toHaveAttribute("href", "/reset-password");
  });
});

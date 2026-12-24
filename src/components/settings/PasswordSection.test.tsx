import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/services/apiClient";
import { renderWithApp } from "@/test/renderWithApp";
import { PasswordSection } from "./PasswordSection";

let user: { id: string; email: string; has_password: boolean } | null = null;
const changePassword = vi.fn();
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user }) }));
vi.mock("@guru/shared/api/authService", () => ({
  auth: { getUser: async () => ({ data: { user: null }, error: null }) },
  changePassword: (input: unknown) => changePassword(input),
}));
// Google's button, minus Google: pressing it hands over a credential.
vi.mock("@/lib/googleClient", () => ({ GOOGLE_CLIENT_ID: "test-client", GOOGLE_SIGN_IN_CONFIGURED: true }));
vi.mock("@/components/auth/GoogleSignIn", () => ({
  GoogleSignIn: ({ onCredential }: { onCredential: (c: string) => void }) => (
    <button type="button" onClick={() => onCredential("google-id-token")}>
      Confirm with Google
    </button>
  ),
}));

const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  changePassword.mockReset();
  user = { id: "user-a", email: "member@example.com", has_password: true };
});

describe("PasswordSection (#260)", () => {
  it("changes the password with the current one", async () => {
    changePassword.mockResolvedValue({});
    renderWithApp(<PasswordSection />);
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    fill("Current password", "old-password");
    fill("New password", "a-long-password");
    fill("Confirm password", "a-long-password");
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(changePassword).toHaveBeenCalledWith({ currentPassword: "old-password", newPassword: "a-long-password" });
  });

  it("says when the current password is wrong and keeps the dialog open", async () => {
    changePassword.mockRejectedValue(new ApiError(400, "Your current password is wrong.", "Bad Request"));
    renderWithApp(<PasswordSection />);
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    fill("Current password", "guess");
    fill("New password", "a-long-password");
    fill("Confirm password", "a-long-password");
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your current password is wrong.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("checks the fields before sending", () => {
    renderWithApp(<PasswordSection />);
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    fill("New password", "a-long-password");
    fill("Confirm password", "another-password");
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(screen.getByText("The passwords don't match.")).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it("lets a Google member add a password, confirming with Google in step 2", async () => {
    user = { id: "user-a", email: "member@example.com", has_password: false };
    changePassword.mockResolvedValue({});
    renderWithApp(<PasswordSection />);
    fireEvent.click(screen.getByRole("button", { name: "Add a password" }));
    expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
    expect(screen.queryByLabelText("Current password")).not.toBeInTheDocument();
    fill("New password", "a-long-password");
    fill("Confirm password", "a-long-password");
    fireEvent.click(screen.getByRole("button", { name: "Continue to Google" }));
    expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm with Google" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(changePassword).toHaveBeenCalledWith({ googleCredential: "google-id-token", newPassword: "a-long-password" });
  });

  it("says when Google didn't confirm the member", async () => {
    user = { id: "user-a", email: "member@example.com", has_password: false };
    changePassword.mockRejectedValue(new ApiError(400, "Google didn't confirm it's you.", "Bad Request"));
    renderWithApp(<PasswordSection />);
    fireEvent.click(screen.getByRole("button", { name: "Add a password" }));
    fill("New password", "a-long-password");
    fill("Confirm password", "a-long-password");
    fireEvent.click(screen.getByRole("button", { name: "Continue to Google" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm with Google" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Use the Google account you signed up with");
  });
});

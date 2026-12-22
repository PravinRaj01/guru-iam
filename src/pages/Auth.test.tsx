import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import Auth from "./Auth";

const signIn = vi.fn();
const signUp = vi.fn();
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ signIn, signUp }) }));
vi.mock("@/services/authService", () => ({ auth: { getUser: async () => ({ data: { user: null }, error: null }) } }));
vi.mock("@/hooks/useSessionManager", () => ({ setSessionInfo: vi.fn() }));

// Radix's checkbox measures itself; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

beforeEach(() => {
  signIn.mockResolvedValue({ id: "user-a" });
  signUp.mockResolvedValue({ id: "user-a" });
});

const fill = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("Auth", () => {
  it("asks for the missing fields in plain words", () => {
    renderWithApp(<Auth />, { path: "/auth" });
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByText("Enter your email.")).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(signIn).not.toHaveBeenCalled();
  });

  it("signs in with the email and password", async () => {
    renderWithApp(<Auth />, { path: "/auth" });
    fill("Email", "member@example.com");
    fill("Password", "a-long-password");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(signIn).toHaveBeenCalledWith("member@example.com", "a-long-password"));
  });

  it("switches to sign-up and checks the passwords match", () => {
    renderWithApp(<Auth />, { path: "/auth" });
    fireEvent.click(screen.getByRole("button", { name: "Create an account" }));
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();

    fill("Email", "member@example.com");
    fill("Password", "a-long-password");
    fill("Confirm password", "something-else");
    fireEvent.click(screen.getByRole("button", { name: "Create account and set up" }));
    // The error belongs to the confirm field, and goes once the two match.
    expect(screen.getByLabelText("Confirm password")).toHaveAccessibleDescription("The passwords don't match.");
    expect(signUp).not.toHaveBeenCalled();
    fill("Confirm password", "a-long-password");
    expect(screen.queryByText("The passwords don't match.")).not.toBeInTheDocument();
  });

  it("lets a visitor read it in Tamil before they have an account", () => {
    renderWithApp(<Auth />, { path: "/auth" });
    fireEvent.click(screen.getByRole("radio", { name: "தமிழ்" }));
    expect(screen.getByRole("heading", { name: "உள்நுழைக" })).toBeInTheDocument();
  });
});

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/services/apiClient";
import { renderWithApp } from "@/test/renderWithApp";
import Auth from "./Auth";

const signIn = vi.fn();
const signUp = vi.fn();
const signInWithGoogle = vi.fn();
const getMyProfile = vi.fn();
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ signIn, signUp, signInWithGoogle }) }));
vi.mock("@guru/shared/api/profileService", () => ({ getMyProfile: () => getMyProfile() }));
// Google's real button is an iframe from Google; this stand-in hands over a token.
vi.mock("@/components/auth/GoogleSignIn", () => ({
  GoogleSignIn: ({ onCredential }: { onCredential: (credential: string) => void }) => (
    <button type="button" onClick={() => onCredential("google-id-token")}>
      Continue with Google
    </button>
  ),
}));
const navigate = vi.fn();
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => navigate,
}));
vi.mock("@guru/shared/api/authService", () => ({ auth: { getUser: async () => ({ data: { user: null }, error: null }) } }));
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
  it("sends a new Google account to onboarding (#168)", async () => {
    signInWithGoogle.mockResolvedValue({ id: "user-a" });
    getMyProfile.mockResolvedValue({ onboarding_completed: false });
    renderWithApp(<Auth />, { path: "/auth" });
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/onboarding", { replace: true }));
    expect(signInWithGoogle).toHaveBeenCalledWith("google-id-token");
  });

  it("says plainly when the email belongs to another Google account", async () => {
    signInWithGoogle.mockRejectedValue(
      new ApiError(409, "This email is linked to a different Google account.", "Conflict"),
    );
    renderWithApp(<Auth />, { path: "/auth", language: "ms" });
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    expect(
      await screen.findByText("E-mel ini dipautkan kepada akaun Google lain. Guna akaun itu, atau kata laluan anda."),
    ).toBeInTheDocument();
  });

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

  it("drops the space a phone keyboard adds after the email", async () => {
    renderWithApp(<Auth />, { path: "/auth" });
    fill("Email", " member@example.com ");
    fill("Password", "secret");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    // Sign-in has no minimum length, so old 6-character passwords still work.
    await waitFor(() => expect(signIn).toHaveBeenCalledWith("member@example.com", "secret"));
  });

  it("says in the form when the email and password don't match", async () => {
    signIn.mockRejectedValue(new ApiError(401, "Invalid email or password", "Invalid email or password"));
    renderWithApp(<Auth />, { path: "/auth" });
    fill("Email", "member@example.com");
    fill("Password", "wrong-password");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That email and password don't match.");
  });

  it("offers to sign in when the email already has an account", async () => {
    signUp.mockRejectedValue(new ApiError(409, "already registered", "already registered"));
    renderWithApp(<Auth />, { path: "/auth" });
    fireEvent.click(screen.getByRole("button", { name: "Create an account" }));
    fill("Email", "member@example.com");
    fill("Password", "a-long-password");
    fill("Confirm password", "a-long-password");
    fireEvent.click(screen.getByRole("button", { name: "Create account and set up" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This email already has an account.");

    fireEvent.click(screen.getByRole("button", { name: "Sign in instead" }));
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("member@example.com");
  });

  it("asks new accounts for 8 characters and doesn't call repeats strong", () => {
    renderWithApp(<Auth />, { path: "/auth" });
    fireEvent.click(screen.getByRole("button", { name: "Create an account" }));
    expect(screen.getByText(/At least 8 characters/)).toBeInTheDocument();

    fill("Password", "aaaaaaaaaaaaaaaa");
    expect(screen.getByText("Weak")).toBeInTheDocument();
    fill("Password", "a calm river morning");
    expect(screen.getByText("Strong")).toBeInTheDocument();

    fill("Email", "member@example.com");
    fill("Password", "seven77");
    fill("Confirm password", "seven77");
    fireEvent.click(screen.getByRole("button", { name: "Create account and set up" }));
    expect(screen.getByText("Use at least 8 characters.")).toBeInTheDocument();
    expect(signUp).not.toHaveBeenCalled();
  });

  it("lets a visitor read it in Tamil before they have an account", () => {
    renderWithApp(<Auth />, { path: "/auth" });
    fireEvent.click(screen.getByRole("radio", { name: "தமிழ்" }));
    expect(screen.getByRole("heading", { name: "உள்நுழைக" })).toBeInTheDocument();
  });
});

describe("Auth email links (#145)", () => {
  it("links to password reset from sign-in", () => {
    renderWithApp(<Auth />, { path: "/auth" });
    expect(screen.getByRole("link", { name: "Forgot password?" })).toHaveAttribute("href", "/reset-password");
  });

  it("sends the chosen language with sign-up, for the confirmation email", async () => {
    renderWithApp(<Auth />, { path: "/auth", language: "ms" });
    fireEvent.click(screen.getByRole("button", { name: "Cipta akaun" }));
    fill("Emel", "member@example.com");
    fill("Kata laluan", "a-long-password");
    fill("Sahkan kata laluan", "a-long-password");
    fireEvent.submit(screen.getByLabelText("Emel").closest("form")!);
    await waitFor(() =>
      expect(signUp).toHaveBeenCalledWith("member@example.com", "a-long-password", undefined, "ms"),
    );
  });
});

describe("Auth on a phone (#213)", () => {
  it("shows the logo, the form and three lines about Guru, without the story", () => {
    // jsdom is 1024 px wide, which counts as a desktop; this is a phone.
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList,
    );
    const { container } = renderWithApp(<Auth />, { path: "/auth" });
    expect(container.querySelector('img[src="/logos/logo.webp"]')).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText("Check in daily and watch your streak grow")).toBeInTheDocument();
    expect(screen.getByText("A coach to talk to at any hour")).toBeInTheDocument();
    expect(screen.getByText("A community that cheers your milestones")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "About Guru" })).not.toBeInTheDocument();
  });
});

// The Google button on the sign-in and sign-up screens, with the phone's
// Google dialogs faked (lib/google-sign-in has its own tests).
import { act, fireEvent, renderHook, screen } from "@testing-library/react-native";

import { SESSION_STORAGE_KEY } from "@guru/shared/api/client";

import { forgetGoogleAccount, getGoogleIdToken } from "@/lib/google-sign-in";
import { deviceStorage } from "@/lib/storage";
import { useAuth } from "@/providers/auth-provider";
import { SignIn } from "@/screens/auth/sign-in";
import { SignUp } from "@/screens/auth/sign-up";
import { Providers, fakeApi, profile, renderWithProviders, saveSession, sessionResponse } from "@/test-utils";

let mockAvailable = true;
jest.mock("@/lib/google-sign-in", () => ({
  get googleSignInAvailable() {
    return mockAvailable;
  },
  getGoogleIdToken: jest.fn(),
  forgetGoogleAccount: jest.fn(async () => {}),
}));

const idToken = jest.mocked(getGoogleIdToken);

beforeEach(() => {
  mockAvailable = true;
  idToken.mockReset();
});

const pressGoogle = () => fireEvent.press(screen.getByRole("button", { name: "Continue with Google" }));

describe("Google sign-in", () => {
  it("sends Google's token to the API and saves the session", async () => {
    idToken.mockResolvedValueOnce("google-id-token");
    const api = fakeApi({
      "POST /auth/google": (body) => {
        expect(body).toEqual({ credential: "google-id-token" });
        return { body: sessionResponse() };
      },
      "GET /profiles/me": { body: profile() },
    });
    await renderWithProviders(<SignIn />);
    await pressGoogle();

    expect(api).toHaveBeenCalledTimes(2);
    expect(deviceStorage.getItem(SESSION_STORAGE_KEY)).toContain("kavi@example.com");
  });

  it("does nothing when the Google dialog is closed", async () => {
    idToken.mockResolvedValueOnce(null);
    const api = fakeApi({});
    await renderWithProviders(<SignIn />);
    await pressGoogle();

    expect(api).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Continue with Google" })).not.toBeDisabled();
  });

  it("says when the email belongs to a different Google account", async () => {
    idToken.mockResolvedValueOnce("google-id-token");
    fakeApi({
      "POST /auth/google": { status: 409, body: { detail: "This email is linked to a different Google account." } },
    });
    await renderWithProviders(<SignIn />);
    await pressGoogle();

    expect(
      await screen.findByText("This email is linked to a different Google account. Use that one, or your password."),
    ).toBeTruthy();
  });

  it("offers the email form when Google itself refuses", async () => {
    idToken.mockRejectedValueOnce(Object.assign(new Error("[DEVELOPER_ERROR] bad client"), { code: "DEVELOPER_ERROR" }));
    const api = fakeApi({});
    await renderWithProviders(<SignIn />);
    await pressGoogle();

    expect(await screen.findByText("Google sign-in didn't work. Try again, or use your email.")).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  });

  it("says when the phone is offline", async () => {
    idToken.mockResolvedValueOnce("google-id-token");
    fakeApi({ "POST /auth/google": new TypeError("Network request failed") });
    await renderWithProviders(<SignIn />);
    await pressGoogle();

    expect(await screen.findByText("Couldn't reach Guru. Check your connection and try again.")).toBeTruthy();
  });

  it("is called sign up on the sign-up screen", async () => {
    fakeApi({});
    await renderWithProviders(<SignUp />);

    expect(screen.getByRole("button", { name: "Sign up with Google" })).toBeTruthy();
  });

  it("is hidden in a build without Google sign-in", async () => {
    mockAvailable = false;
    fakeApi({});
    await renderWithProviders(<SignIn />);

    expect(screen.queryByRole("button", { name: "Continue with Google" })).toBeNull();
    expect(screen.queryByText("or")).toBeNull();
  });

  it("forgets the Google account when signing out", async () => {
    saveSession();
    fakeApi({ "GET /profiles/me": { body: profile() }, "POST /auth/logout": { status: 204 } });
    const { result } = await renderHook(() => useAuth(), { wrapper: Providers });
    await act(() => result.current.signOut());

    expect(forgetGoogleAccount).toHaveBeenCalled();
    expect(result.current.status).toBe("signedOut");
  });
});

// Settings → Account → Password (#260), with the phone's Google dialog faked.
import { act, fireEvent, screen } from "@testing-library/react-native";

import { SESSION_STORAGE_KEY } from "@guru/shared/api/client";

import { getGoogleIdToken } from "@/lib/google-sign-in";
import { dialog } from "@/components/dialog";
import { deviceStorage } from "@/lib/storage";
import { PasswordSettings } from "@/screens/settings/password";
import { fakeApi as fakeRoutes, profile, renderWithProviders, saveSession, sessionResponse, user } from "@/test-utils";

let mockAvailable = true;
jest.mock("@/lib/google-sign-in", () => ({
  get googleSignInAvailable() {
    return mockAvailable;
  },
  getGoogleIdToken: jest.fn(),
  forgetGoogleAccount: jest.fn(async () => {}),
}));

const idToken = jest.mocked(getGoogleIdToken);

/** The fake API, with the profile the auth provider loads. Returns the password calls. */
function fakeApi(routes: Parameters<typeof fakeRoutes>[0]) {
  const mock = fakeRoutes({ "GET /profiles/me": { body: profile() }, ...routes });
  return {
    get calls() {
      return mock.mock.calls.filter(([url]) => String(url).endsWith("/auth/password"));
    },
  };
}

beforeEach(() => {
  mockAvailable = true;
  idToken.mockReset();
  jest.spyOn(dialog, "alert").mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

const type = (label: string, value: string) => fireEvent.changeText(screen.getByLabelText(label), value);
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));

async function render(hasPassword: boolean) {
  saveSession({ user: user({ has_password: hasPassword }) });
  await renderWithProviders(<PasswordSettings />);
  await act(async () => {});
}

describe("Password settings", () => {
  it("changes the password with the current one and keeps this phone signed in", async () => {
    const api = fakeApi({
      "POST /auth/password": (body) => {
        expect(body).toEqual({
          new_password: "battery-staple",
          current_password: "correct-horse",
          google_credential: null,
        });
        return { body: sessionResponse({ refresh_token: "fresh" }) };
      },
    });
    await render(true);
    await press("Change password");
    await type("Current password", "correct-horse");
    await type("New password", "battery-staple");
    await type("Confirm password", "battery-staple");
    await press("Save new password");

    expect(api.calls).toHaveLength(1);
    expect(deviceStorage.getItem(SESSION_STORAGE_KEY)).toContain("fresh");
    expect(dialog.alert).toHaveBeenCalledWith("Password changed", expect.stringContaining("Other devices"), undefined, {
      tone: "success",
    });
    expect(screen.getByRole("button", { name: "Change password" })).toBeTruthy();
  });

  it("says when the current password is wrong", async () => {
    fakeApi({ "POST /auth/password": { status: 400, body: { detail: "Your current password is wrong." } } });
    await render(true);
    await press("Change password");
    await type("Current password", "guess");
    await type("New password", "battery-staple");
    await type("Confirm password", "battery-staple");
    await press("Save new password");

    expect(screen.getByText("Your current password is wrong.")).toBeTruthy();
    expect(dialog.alert).not.toHaveBeenCalled();
  });

  it("checks the fields before sending", async () => {
    const api = fakeApi({});
    await render(true);
    await press("Change password");
    await type("New password", "short");
    await press("Save new password");

    expect(screen.getByText("Enter your password.")).toBeTruthy();
    expect(screen.getByText("Use at least 8 characters.")).toBeTruthy();
    expect(api.calls).toHaveLength(0);
  });

  it("lets a Google member add a password after confirming with Google", async () => {
    idToken.mockResolvedValueOnce("google-id-token");
    const api = fakeApi({
      "POST /auth/password": (body) => {
        expect(body).toEqual({
          new_password: "battery-staple",
          current_password: null,
          google_credential: "google-id-token",
        });
        return { body: sessionResponse() };
      },
    });
    await render(false);
    await press("Add a password");
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    expect(screen.queryByLabelText("Current password")).toBeNull();
    await type("New password", "battery-staple");
    await type("Confirm password", "battery-staple");
    await press("Continue to Google");
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    await press("Confirm with Google");

    expect(api.calls).toHaveLength(1);
    expect(dialog.alert).toHaveBeenCalledWith("Password added", expect.stringContaining("or with Google"), undefined, {
      tone: "success",
    });
  });

  it("does nothing when the Google dialog is closed", async () => {
    idToken.mockResolvedValueOnce(null);
    const api = fakeApi({});
    await render(false);
    await press("Add a password");
    await type("New password", "battery-staple");
    await type("Confirm password", "battery-staple");
    await press("Continue to Google");
    await press("Confirm with Google");

    expect(api.calls).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Confirm with Google" })).not.toBeDisabled();
  });

  it("says when Google didn't confirm the member", async () => {
    idToken.mockResolvedValueOnce("someone-elses-token");
    fakeApi({ "POST /auth/password": { status: 400, body: { detail: "Google didn't confirm it's you." } } });
    await render(false);
    await press("Add a password");
    await type("New password", "battery-staple");
    await type("Confirm password", "battery-staple");
    await press("Continue to Google");
    await press("Confirm with Google");

    expect(screen.getByText(/Use the Google account you signed up with/)).toBeTruthy();
  });

  it("isn't offered to a Google member when this build has no Google sign-in", async () => {
    mockAvailable = false;
    fakeApi({});
    await render(false);
    expect(screen.queryByText("Add a password")).toBeNull();
  });
});

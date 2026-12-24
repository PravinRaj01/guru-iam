import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { Text } from "react-native";

import { useAuth } from "@/providers/auth-provider";
import { dialog } from "@/components/dialog";
import { ConfirmEmail } from "@/screens/email-links/confirm-email";
import { ResetPassword } from "@/screens/email-links/reset-password";
import { fakeApi, profile, renderWithProviders, saveSession, sessionResponse, user } from "@/test-utils";

// Shows the auth status, so a test can wait for sign-in to settle.
function Status() {
  const { status } = useAuth();
  return <Text testID="status">{status}</Text>;
}

let alert: jest.SpyInstance;
beforeEach(() => {
  alert = jest.spyOn(dialog, "alert").mockImplementation(() => {});
  jest.mocked(router.replace).mockClear();
});
afterEach(() => jest.restoreAllMocks());

describe("Confirm email", () => {
  it("confirms as it opens, then sends a signed-out person to sign in", async () => {
    const sent: unknown[] = [];
    fakeApi({
      "POST /auth/email/confirm": (body) => {
        sent.push(body);
        return { status: 204 };
      },
    });
    await renderWithProviders(<ConfirmEmail token="tok-1" />);

    expect(await screen.findByText("Email confirmed")).toBeTruthy();
    expect(sent).toEqual([{ token: "tok-1" }]);
    await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));
    expect(router.replace).toHaveBeenCalledWith("/sign-in");
  });

  it("reads the account again for a signed-in member and opens the community", async () => {
    saveSession();
    const reads: string[] = [];
    fakeApi({
      "GET /profiles/me": { body: profile() },
      "POST /auth/email/confirm": { status: 204 },
      "GET /auth/me": () => {
        reads.push("me");
        return { body: user({ email_confirmed: true } as never) };
      },
    });
    await renderWithProviders(
      <>
        <Status />
        <ConfirmEmail token="tok-2" />
      </>,
    );
    await waitFor(() => expect(screen.getByTestId("status").props.children).toBe("signedIn"));

    await fireEvent.press(await screen.findByRole("button", { name: "Go to the community" }));

    expect(router.replace).toHaveBeenCalledWith("/community");
    await waitFor(() => expect(reads).toEqual(["me"]));
  });

  it("offers a signed-in member a new link when this one has expired", async () => {
    saveSession();
    let resends = 0;
    fakeApi({
      "GET /profiles/me": { body: profile() },
      "POST /auth/email/confirm": { status: 400, body: { detail: "This link has expired." } },
      "POST /auth/email/resend": () => {
        resends += 1;
        return resends === 1 ? { status: 204 } : { status: 429, body: { detail: "Too many" } };
      },
    });
    await renderWithProviders(
      <>
        <Status />
        <ConfirmEmail token="tok-3" />
      </>,
    );
    await waitFor(() => expect(screen.getByTestId("status").props.children).toBe("signedIn"));

    expect(await screen.findByText("This link has expired")).toBeTruthy();
    expect(screen.getByText(/Send a new one and open the newest email/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Send a new link" }));

    expect(await screen.findByText("Sent. Check your inbox.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send a new link" }).props.accessibilityState.disabled).toBe(true);
  });

  it("asks a signed-out person to sign in for a new link", async () => {
    fakeApi({ "POST /auth/email/confirm": { status: 400, body: { detail: "This link has expired." } } });
    await renderWithProviders(<ConfirmEmail token="tok-4" />);

    expect(await screen.findByText(/Sign in to send yourself a new one/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send a new link" })).toBeNull();
  });

  it("offers to try again when the connection drops", async () => {
    let calls = 0;
    fakeApi({
      "POST /auth/email/confirm": () => (++calls === 1 ? new TypeError("Network request failed") : { status: 204 }),
    });
    await renderWithProviders(<ConfirmEmail token="tok-5" />);
    expect(await screen.findByText("We couldn't confirm your email")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send a new link" })).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Email confirmed")).toBeTruthy();
    expect(calls).toBe(2);
  });

  it("treats a link without a token as expired", async () => {
    const api = fakeApi({});
    await renderWithProviders(<ConfirmEmail />);
    expect(await screen.findByText("This link has expired")).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  });
});

describe("Reset password", () => {
  it("asks for the email when the link has no token", async () => {
    fakeApi({});
    await renderWithProviders(<ResetPassword />);
    expect(await screen.findByText("Reset your password")).toBeTruthy();
  });

  it("checks the new password before sending it", async () => {
    const api = fakeApi({});
    await renderWithProviders(<ResetPassword token="tok-6" />);

    await fireEvent.press(await screen.findByRole("button", { name: "Save password and sign in" }));
    expect(screen.getByText("Enter your password.")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("New password"), "short");
    await fireEvent.press(screen.getByRole("button", { name: "Save password and sign in" }));
    expect(screen.getByText("Use at least 8 characters.")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("New password"), "a-long-new-password");
    await fireEvent.changeText(screen.getByLabelText("Confirm password"), "something-else");
    await fireEvent.press(screen.getByRole("button", { name: "Save password and sign in" }));
    expect(screen.getByText("The passwords don't match.")).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  });

  it("saves the password, signs in and opens the app", async () => {
    const sent: unknown[] = [];
    fakeApi({
      "POST /auth/password/reset": (body) => {
        sent.push(body);
        return { body: sessionResponse() };
      },
      "GET /profiles/me": { body: profile() },
    });
    await renderWithProviders(
      <>
        <Status />
        <ResetPassword token="tok-7" />
      </>,
    );

    await fireEvent.changeText(await screen.findByLabelText("New password"), "a-long-new-password");
    await fireEvent.changeText(screen.getByLabelText("Confirm password"), "a-long-new-password");
    await fireEvent.press(screen.getByRole("button", { name: "Save password and sign in" }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(sent).toEqual([{ token: "tok-7", password: "a-long-new-password" }]);
    expect(screen.getByTestId("status").props.children).toBe("signedIn");
    expect(alert.mock.calls.at(-1)?.[0]).toBe("Password changed");
  });

  it("offers a new link when this one has expired", async () => {
    fakeApi({ "POST /auth/password/reset": { status: 400, body: { detail: "This link has expired." } } });
    await renderWithProviders(<ResetPassword token="tok-8" />);

    await fireEvent.changeText(await screen.findByLabelText("New password"), "a-long-new-password");
    await fireEvent.changeText(screen.getByLabelText("Confirm password"), "a-long-new-password");
    await fireEvent.press(screen.getByRole("button", { name: "Save password and sign in" }));

    expect(await screen.findByText("This link has expired")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Send me a new link" }));
    expect(await screen.findByText("Reset your password")).toBeTruthy();
  });

  it("says when Guru can't be reached", async () => {
    fakeApi({ "POST /auth/password/reset": new TypeError("Network request failed") });
    await renderWithProviders(<ResetPassword token="tok-9" />);

    await fireEvent.changeText(await screen.findByLabelText("New password"), "a-long-new-password");
    await fireEvent.changeText(screen.getByLabelText("Confirm password"), "a-long-new-password");
    await fireEvent.press(screen.getByRole("button", { name: "Save password and sign in" }));

    expect(await screen.findByText("Couldn't reach Guru. Check your connection and try again.")).toBeTruthy();
  });
});

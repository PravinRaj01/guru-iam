import { fireEvent, screen } from "@testing-library/react-native";

import { SESSION_STORAGE_KEY } from "@guru/shared/api/client";

import { deviceStorage } from "@/lib/storage";
import { SignIn } from "@/screens/auth/sign-in";
import { fakeApi, profile, renderWithProviders, sessionResponse } from "@/test-utils";

const fill = async (email: string, password: string) => {
  await fireEvent.changeText(screen.getByLabelText("Email"), email);
  await fireEvent.changeText(screen.getByLabelText("Password"), password);
};

describe("SignIn", () => {
  it("asks for the email and password before calling the server", async () => {
    const api = fakeApi({});
    await renderWithProviders(<SignIn />);
    await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));

    expect(screen.getByText("Enter your email.")).toBeTruthy();
    expect(screen.getByText("Enter your password.")).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  });

  it("says when the email and password don't match", async () => {
    fakeApi({ "POST /auth/login": { status: 401, body: { detail: "Incorrect email or password" } } });
    await renderWithProviders(<SignIn />);
    await fill("kavi@example.com", "wrong");
    await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("That email and password don't match. Check them and try again. Signed up with Google? Use Continue with Google.")).toBeTruthy();
  });

  it("says when the phone is offline", async () => {
    fakeApi({ "POST /auth/login": new TypeError("Network request failed") });
    await renderWithProviders(<SignIn />);
    await fill("kavi@example.com", "secret-pass");
    await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByText("Couldn't reach Guru. Check your connection and try again.")).toBeTruthy();
  });

  it("trims the email and saves the session on the phone", async () => {
    const api = fakeApi({
      "POST /auth/login": (body) => {
        expect(body).toEqual({ email: "kavi@example.com", password: "secret-pass" });
        return { body: sessionResponse() };
      },
      "GET /profiles/me": { body: profile() },
    });
    await renderWithProviders(<SignIn />);
    await fill("kavi@example.com ", "secret-pass");
    await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));

    expect(api).toHaveBeenCalledTimes(2);
    expect(deviceStorage.getItem(SESSION_STORAGE_KEY)).toContain("kavi@example.com");
  });
});

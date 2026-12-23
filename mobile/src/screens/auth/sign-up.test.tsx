import { fireEvent, screen } from "@testing-library/react-native";
import { router } from "expo-router";

import { SignUp } from "@/screens/auth/sign-up";
import { fakeApi, profile, renderWithProviders, sessionResponse } from "@/test-utils";

const fill = async (email: string, password: string, confirm: string) => {
  await fireEvent.changeText(screen.getByLabelText("Email"), email);
  await fireEvent.changeText(screen.getByLabelText("Password"), password);
  await fireEvent.changeText(screen.getByLabelText("Confirm password"), confirm);
};
const submit = () => fireEvent.press(screen.getByRole("button", { name: "Create account and set up" }));

describe("SignUp", () => {
  it("checks the password's length and that it was typed the same twice", async () => {
    const api = fakeApi({});
    await renderWithProviders(<SignUp />);

    await fill("kavi@example.com", "short", "short");
    await submit();
    expect(screen.getByText("Use at least 8 characters.")).toBeTruthy();

    await fill("kavi@example.com", "a long passphrase", "a long passfrase");
    await submit();
    expect(screen.getByText("The passwords don't match.")).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  });

  it("shows how strong the password is", async () => {
    fakeApi({});
    await renderWithProviders(<SignUp />);
    await fireEvent.changeText(screen.getByLabelText("Password"), "Correct Horse 42!");
    expect(screen.getByText("Strong")).toBeTruthy();
  });

  it("offers to sign in when the email already has an account", async () => {
    fakeApi({ "POST /auth/signup": { status: 409, body: { detail: "Email already registered" } } });
    await renderWithProviders(<SignUp />);
    await fill("kavi@example.com", "a long passphrase", "a long passphrase");
    await submit();

    expect(await screen.findByText("This email already has an account.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("link", { name: "Sign in instead" }));
    expect(router.replace).toHaveBeenCalledWith("/sign-in");
  });

  it("sends the name and the app's language with the new account", async () => {
    const api = fakeApi({
      "POST /auth/signup": (body) => {
        expect(body).toEqual({ email: "kavi@example.com", password: "a long passphrase", pseudonym: "Kavi", language: "en" });
        return { status: 201, body: sessionResponse() };
      },
      "GET /profiles/me": { body: profile({ onboarding_completed: false }) },
    });
    await renderWithProviders(<SignUp />);
    await fireEvent.changeText(screen.getByLabelText("Display name (optional)"), " Kavi ");
    await fill("kavi@example.com", "a long passphrase", "a long passphrase");
    await submit();

    expect(api).toHaveBeenCalledTimes(2);
  });
});

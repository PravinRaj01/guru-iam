import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";

import { useAuth } from "@/providers/auth-provider";
import { Onboarding } from "@/screens/onboarding";
import { fakeApi, profile, renderWithProviders, saveSession, user } from "@/test-utils";

function Status() {
  return <Text testID="status">{useAuth().status}</Text>;
}

async function renderOnboarding(routes: Parameters<typeof fakeApi>[0], needsConfirmation = false) {
  saveSession({ user: user({ needs_email_confirmation: needsConfirmation }) });
  const api = fakeApi({ "GET /profiles/me": { body: profile({ onboarding_completed: false }) }, ...routes });
  await renderWithProviders(
    <>
      <Status />
      <Onboarding />
    </>,
  );
  await waitFor(() => expect(screen.getByTestId("status").props.children).toBe("onboarding"));
  return api;
}

describe("Onboarding", () => {
  it("shows step 1 of 2 and waits for a choice before moving on", async () => {
    await renderOnboarding({});
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(7);
    expect(screen.getByRole("button", { name: "Next: your start date" })).toBeDisabled();

    await fireEvent.press(screen.getByRole("radio", { name: "Smoking" }));
    await fireEvent.press(screen.getByRole("button", { name: "Next: your start date" }));
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
  });

  it("reminds a new account to confirm its email", async () => {
    await renderOnboarding({}, true);
    expect(screen.getByText("We've emailed you a link to confirm your address. Two quick questions first.")).toBeTruthy();
  });

  it("saves both answers and opens the app", async () => {
    const api = await renderOnboarding({
      "PATCH /profiles/me": (body) => {
        expect(body).toMatchObject({ addiction_type: "gaming", onboarding_completed: true });
        return { body: profile({ addiction_type: "gaming" }) };
      },
    });
    await fireEvent.press(screen.getByRole("radio", { name: "Gaming" }));
    await fireEvent.press(screen.getByRole("button", { name: "Next: your start date" }));
    await fireEvent.press(screen.getByRole("button", { name: "Start my journey" }));

    await waitFor(() => expect(screen.getByTestId("status").props.children).toBe("signedIn"));
    expect(api).toHaveBeenCalledWith(expect.stringContaining("/profiles/me"), expect.objectContaining({ method: "PATCH" }));
  });

  it("says when saving fails and keeps the answers", async () => {
    await renderOnboarding({ "PATCH /profiles/me": { status: 500, body: { detail: "boom" } } });
    await fireEvent.press(screen.getByRole("radio", { name: "Alcohol" }));
    await fireEvent.press(screen.getByRole("button", { name: "Next: your start date" }));
    await fireEvent.press(screen.getByRole("button", { name: "Start my journey" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Something went wrong on our side. Try again in a moment.")).toBeTruthy();
    expect(screen.getByTestId("status").props.children).toBe("onboarding");
  });
});

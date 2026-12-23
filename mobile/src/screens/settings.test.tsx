import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { Appearance, Text } from "react-native";

import { deviceStorage } from "@/lib/storage";
import { useAuth } from "@/providers/auth-provider";
import { LANGUAGE_KEY } from "@/providers/language-provider";
import { THEME_KEY } from "@/providers/theme-provider";
import { Settings } from "@/screens/settings";
import { fakeApi, profile, renderWithProviders, saveSession } from "@/test-utils";

function Status() {
  return <Text testID="status">{useAuth().status}</Text>;
}

async function renderSettings(routes: Parameters<typeof fakeApi>[0] = {}) {
  saveSession();
  const api = fakeApi({ "GET /profiles/me": { body: profile() }, ...routes });
  await renderWithProviders(
    <>
      <Status />
      <Settings />
    </>,
  );
  await waitFor(() => expect(screen.getByTestId("status").props.children).toBe("signedIn"));
  return api;
}

describe("Settings", () => {
  it("shows the saved mode and language as chosen", async () => {
    deviceStorage.setItem(THEME_KEY, "dark");
    await renderSettings();
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "System" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "English" })).toBeChecked();
  });

  it("applies and saves a new mode", async () => {
    const setColorScheme = jest.spyOn(Appearance, "setColorScheme");
    await renderSettings();
    expect(setColorScheme).toHaveBeenLastCalledWith("auto");

    await fireEvent.press(screen.getByRole("radio", { name: "Light" }));

    expect(setColorScheme).toHaveBeenLastCalledWith("light");
    expect(deviceStorage.getItem(THEME_KEY)).toBe("light");
    expect(screen.getByRole("radio", { name: "Light" })).toBeChecked();
  });

  it("switches the screen's words when Tamil is chosen", async () => {
    await renderSettings();
    await fireEvent.press(screen.getByRole("radio", { name: "தமிழ்" }));

    expect(deviceStorage.getItem(LANGUAGE_KEY)).toBe("ta");
    expect(screen.getByRole("header", { name: "மொழி" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "இருள்" })).toBeTruthy();
  });

  it("shows who is signed in and signs out", async () => {
    await renderSettings({ "POST /auth/logout": { status: 204 } });
    expect(screen.getByText("kavi@example.com")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => expect(screen.getByTestId("status").props.children).toBe("signedOut"));
  });
});

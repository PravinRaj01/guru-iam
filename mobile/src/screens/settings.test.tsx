import { fireEvent, render, screen } from "@testing-library/react-native";
import { Appearance } from "react-native";

import { deviceStorage } from "@/lib/storage";
import { LANGUAGE_KEY, LanguageProvider } from "@/providers/language-provider";
import { THEME_KEY, ThemeProvider } from "@/providers/theme-provider";
import { Settings } from "@/screens/settings";

async function renderSettings() {
  return await render(
    <LanguageProvider>
      <ThemeProvider>
        <Settings />
      </ThemeProvider>
    </LanguageProvider>,
  );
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
});

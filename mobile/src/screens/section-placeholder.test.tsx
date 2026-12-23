import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";

import { LanguageProvider } from "@/providers/language-provider";
import { ThemeProvider } from "@/providers/theme-provider";
import { SectionPlaceholder } from "@/screens/section-placeholder";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

const openBrowser = WebBrowser.openBrowserAsync as jest.Mock;

async function renderSection() {
  return await render(
    <LanguageProvider>
      <ThemeProvider>
        <SectionPlaceholder id="recovery" />
      </ThemeProvider>
    </LanguageProvider>,
  );
}

describe("SectionPlaceholder", () => {
  beforeEach(() => openBrowser.mockClear());

  it("lists the section's pages", async () => {
    await renderSection();
    expect(screen.getByRole("header", { name: "Recovery" })).toBeTruthy();
    for (const name of ["Journal", "Goals", "Coping Tools"]) {
      expect(screen.getByRole("link", { name })).toBeTruthy();
    }
    // Built in the app (M3): a button, not a link to the website.
    expect(screen.getByRole("button", { name: "Check In" })).toBeTruthy();
  });

  it("opens a page the app has in the app", async () => {
    await renderSection();
    await fireEvent.press(screen.getByRole("button", { name: "Check In" }));
    expect(router.push).toHaveBeenCalledWith("/check-in");
    expect(openBrowser).not.toHaveBeenCalled();
  });

  it("opens a page at its own address on the website", async () => {
    await renderSection();
    await fireEvent.press(screen.getByRole("link", { name: "Journal" }));
    expect(openBrowser).toHaveBeenCalledWith("https://guru-iam.vercel.app/journal");
  });

  it("opens the first page still on the website from the main button", async () => {
    await renderSection();
    await fireEvent.press(screen.getByRole("link", { name: "Open the website" }));
    expect(openBrowser).toHaveBeenCalledWith("https://guru-iam.vercel.app/journal");
  });
});

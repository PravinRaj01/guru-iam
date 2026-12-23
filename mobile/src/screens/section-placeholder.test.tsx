import { fireEvent, render, screen } from "@testing-library/react-native";
import * as WebBrowser from "expo-web-browser";

import { LanguageProvider } from "@/providers/language-provider";
import { ThemeProvider } from "@/providers/theme-provider";
import { SectionPlaceholder } from "@/screens/section-placeholder";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("expo-router", () => ({ Link: ({ children }: { children: unknown }) => children }));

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
    for (const name of ["Check In", "Journal", "Goals", "Coping Tools"]) {
      expect(screen.getByRole("link", { name })).toBeTruthy();
    }
  });

  it("opens a page at its own address on the website", async () => {
    await renderSection();
    await fireEvent.press(screen.getByRole("link", { name: "Journal" }));
    expect(openBrowser).toHaveBeenCalledWith("https://guru-iam.vercel.app/journal");
  });

  it("opens the section's first page from the main button", async () => {
    await renderSection();
    await fireEvent.press(screen.getByRole("link", { name: "Open the website" }));
    expect(openBrowser).toHaveBeenCalledWith("https://guru-iam.vercel.app/check-in");
  });
});

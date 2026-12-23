import { fireEvent, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";

import type { SectionId } from "@/lib/sections";
import { SectionPlaceholder } from "@/screens/section-placeholder";
import { renderWithProviders } from "@/test-utils";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

const openBrowser = WebBrowser.openBrowserAsync as jest.Mock;

async function renderSection(id: SectionId) {
  // The header (with the notifications bell) needs the app's providers.
  return await renderWithProviders(<SectionPlaceholder id={id} />);
}

describe("SectionPlaceholder", () => {
  beforeEach(() => {
    openBrowser.mockClear();
    jest.mocked(router.push).mockClear();
  });

  it("lists the section's pages", async () => {
    await renderSection("progress");
    expect(screen.getByRole("header", { name: "Progress" })).toBeTruthy();
    for (const name of ["Progress", "Achievements", "Wearables"]) {
      expect(screen.getByRole("link", { name })).toBeTruthy();
    }
  });

  it("opens a page the app has in the app", async () => {
    await renderSection("recovery");
    await fireEvent.press(screen.getByRole("button", { name: "Journal" }));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/recovery", params: { tab: "journal" } });
    expect(openBrowser).not.toHaveBeenCalled();
  });

  it("opens a page at its own address on the website", async () => {
    await renderSection("progress");
    await fireEvent.press(screen.getByRole("link", { name: "Achievements" }));
    expect(openBrowser).toHaveBeenCalledWith("https://guru-iam.vercel.app/achievements");
  });

  it("opens the first page still on the website from the main button", async () => {
    await renderSection("progress");
    await fireEvent.press(screen.getByRole("link", { name: "Open the website" }));
    expect(openBrowser).toHaveBeenCalledWith("https://guru-iam.vercel.app/progress");
  });
});

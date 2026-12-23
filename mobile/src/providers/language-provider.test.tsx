import { act, renderHook } from "@testing-library/react-native";
import { getLocales } from "expo-localization";
import type { ReactNode } from "react";

import { deviceStorage } from "@/lib/storage";
import { LANGUAGE_KEY, LanguageProvider, initialLanguage, useLanguage } from "@/providers/language-provider";

const mockLocales = getLocales as jest.Mock;
const wrapper = ({ children }: { children: ReactNode }) => <LanguageProvider>{children}</LanguageProvider>;

describe("initialLanguage", () => {
  it("uses the saved choice first", () => {
    // The phone is English (jest.setup.ts); the saved Tamil wins.
    deviceStorage.setItem(LANGUAGE_KEY, "ta");
    expect(initialLanguage()).toBe("ta");
  });

  it("takes the first phone language Guru has", () => {
    mockLocales.mockReturnValueOnce([{ languageCode: "fr" }, { languageCode: "ms" }, { languageCode: "en" }]);
    expect(initialLanguage()).toBe("ms");
  });

  it("falls back to English", () => {
    mockLocales.mockReturnValueOnce([{ languageCode: "fr" }, { languageCode: null }]);
    expect(initialLanguage()).toBe("en");
  });

  it("ignores a saved value that isn't a language", () => {
    deviceStorage.setItem(LANGUAGE_KEY, "xx");
    expect(initialLanguage()).toBe("en");
  });
});

describe("LanguageProvider", () => {
  it("translates with the chosen language and saves the choice", async () => {
    const { result } = await renderHook(() => useLanguage(), { wrapper });
    expect(result.current.t("settings.language")).toBe("Language");

    await act(() => result.current.setLanguage("ms"));

    expect(result.current.language).toBe("ms");
    expect(result.current.t("settings.mode.light")).toBe("Cerah");
    expect(deviceStorage.getItem(LANGUAGE_KEY)).toBe("ms");
  });

  it("returns the key when no language has it", async () => {
    const { result } = await renderHook(() => useLanguage(), { wrapper });
    expect(result.current.t("no.such.key" as never)).toBe("no.such.key");
  });
});

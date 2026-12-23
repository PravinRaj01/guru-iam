import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { ThemeProvider, THEME_STORAGE_KEY } from "@/contexts/ThemeContext";
import { getMyProfile, updateMyProfile } from "@guru/shared/api/profileService";
import AppearanceSection from "./AppearanceSection";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-a" } }) }));
vi.mock("@guru/shared/api/profileService", () => ({
  getMyProfile: vi.fn(),
  updateMyProfile: vi.fn(),
}));

const getProfile = vi.mocked(getMyProfile);
const updateProfile = vi.mocked(updateMyProfile);

beforeAll(() => {
  // next-themes reads the device setting; jsdom has no matchMedia.
  // A plain function, so clearing the mocks between tests can't empty it.
  const noop = () => {};
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener: noop,
      removeEventListener: noop,
      addListener: noop,
      removeListener: noop,
    }) as unknown as MediaQueryList;
});

beforeEach(() => {
  vi.clearAllMocks();
  document.documentElement.className = "";
  // The stored profile: a save changes what the next read returns.
  let stored: string | null = null;
  getProfile.mockImplementation(
    async () => ({ background_image_url: stored }) as Awaited<ReturnType<typeof getMyProfile>>,
  );
  updateProfile.mockImplementation(async (changes) => {
    stored = changes.background_image_url ?? null;
    return {} as Awaited<ReturnType<typeof updateMyProfile>>;
  });
});

const show = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <LanguageProvider>
        <ThemeProvider>
          <AppearanceSection />
        </ThemeProvider>
      </LanguageProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
};

describe("AppearanceSection", () => {
  it("turns dark mode on and keeps it on this device", async () => {
    const user = show();
    expect(screen.getByRole("radio", { name: "System" })).toHaveAttribute("aria-checked", "true");

    await user.click(screen.getByRole("radio", { name: "Dark" }));

    expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement).toHaveClass("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("keeps the status-bar colour on the page colour", async () => {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.append(meta);
    // jsdom doesn't load index.css, so stand in for its two --background values.
    const style = document.createElement("style");
    style.textContent = ":root { --background: 1 1% 98%; } .dark { --background: 1 1% 8%; }";
    document.head.append(style);
    const user = show();

    await user.click(screen.getByRole("radio", { name: "Dark" }));
    await waitFor(() => expect(meta.content).toBe("hsl(1 1% 8%)"));
    await user.click(screen.getByRole("radio", { name: "Light" }));
    await waitFor(() => expect(meta.content).toBe("hsl(1 1% 98%)"));

    meta.remove();
    style.remove();
  });

  it("saves the chosen background to the profile", async () => {
    const user = show();
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "None" })).toHaveAttribute("aria-checked", "true"),
    );

    await user.click(screen.getByRole("radio", { name: "Dawn" }));

    expect(updateProfile).toHaveBeenCalledWith({ background_image_url: "/backgrounds/dawn.svg" });
    expect(screen.getByRole("radio", { name: "Dawn" })).toHaveAttribute("aria-checked", "true");
    // Still chosen once the profile is read again after the save.
    await waitFor(() => expect(getProfile).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("radio", { name: "Dawn" })).toHaveAttribute("aria-checked", "true");
  });

  it("goes back to the previous background when the save fails", async () => {
    updateProfile.mockRejectedValue(new Error("offline"));
    const user = show();
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "None" })).toHaveAttribute("aria-checked", "true"),
    );

    await user.click(screen.getByRole("radio", { name: "Forest" }));

    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "None" })).toHaveAttribute("aria-checked", "true"),
    );
    expect(screen.getByRole("radio", { name: "Forest" })).toHaveAttribute("aria-checked", "false");
  });

  it("changes the app language from the same section", async () => {
    const user = show();
    await user.click(screen.getByRole("radio", { name: "Bahasa Melayu" }));

    expect(screen.getByRole("radio", { name: "Bahasa Melayu" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("heading", { name: "Bahasa" })).toBeInTheDocument();
    expect(localStorage.getItem("preferred_language")).toBe("ms");
  });
});

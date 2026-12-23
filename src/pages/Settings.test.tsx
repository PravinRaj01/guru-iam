import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { getMyProfile, updateMyProfile, type Profile } from "@guru/shared/api/profileService";
import Settings from "./Settings";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-a", email: "member@example.com" } }) }));
vi.mock("@guru/shared/api/profileService", () => ({
  getMyProfile: vi.fn(),
  updateMyProfile: vi.fn(),
  resetMyData: vi.fn(),
  deleteMyAccount: vi.fn(),
}));
vi.mock("@guru/shared/api/authService", () => ({
  auth: { signOut: vi.fn(), getUser: async () => ({ data: { user: null }, error: null }) },
}));
vi.mock("@/hooks/usePushNotifications", () => ({
  usePushNotifications: () => ({ isSupported: false, isSubscribed: false, isLoading: false, subscribe: vi.fn(), unsubscribe: vi.fn() }),
}));
// These have their own tests; here only where they sit matters.
vi.mock("@/components/settings/AppearanceSection", () => ({ default: () => <section aria-label="Appearance" /> }));
vi.mock("@/components/settings/AiPrivacyCard", () => ({ AiPrivacyCard: () => <section id="ai-privacy" aria-label="AI and privacy" /> }));
vi.mock("@/components/settings/AiModelCard", () => ({ AiModelCard: () => <section id="ai-model" aria-label="AI model" /> }));

const getProfile = vi.mocked(getMyProfile);
const updateProfile = vi.mocked(updateMyProfile);

const PROFILE = {
  id: "user-a",
  pseudonym: "Sam",
  addiction_type: "alcohol",
  privacy_settings: { share_journal: false, share_check_ins: false, share_milestones: true },
  notification_preferences: { timezone: "Asia/Kuala_Lumpur", chat_head_enabled: false, daily_reminder: true },
} as unknown as Profile;

const show = (path = "/settings") =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Settings />
    </QueryClientProvider>,
    { path },
  );

beforeEach(() => {
  getProfile.mockResolvedValue(PROFILE);
  updateProfile.mockImplementation(async (changes) => ({ ...PROFILE, ...changes }) as Profile);
});

describe("Settings", () => {
  it("lists seven sections and opens Profile first", async () => {
    show();
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    expect(within(nav).getAllByRole("link")).toHaveLength(7);
    expect(await screen.findByRole("textbox", { name: "Display name" })).toHaveValue("Sam");
    expect(screen.queryByRole("switch", { name: "Milestone alerts" })).not.toBeInTheDocument();
  });

  it("opens the AI section from a /settings#ai-model link", () => {
    show("/settings#ai-model");
    expect(screen.getByRole("region", { name: "AI model" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /AI model and privacy/ })).toHaveAttribute("aria-current", "true");
    expect(screen.queryByRole("region", { name: "Appearance" })).not.toBeInTheDocument();
  });

  it("switches section from the list", async () => {
    show();
    fireEvent.click(screen.getByRole("link", { name: /^Reminders/ }));
    expect(await screen.findByRole("switch", { name: "Milestone alerts" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Reminders/ })).toHaveAttribute("aria-current", "true");
  });

  it("saves reminders without touching other sections' settings", async () => {
    show("/settings#reminders");
    const save = await screen.findByRole("button", { name: "Save my reminders" });
    expect(save).toBeDisabled();

    fireEvent.click(screen.getByRole("switch", { name: "Milestone alerts" }));
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    const prefs = updateProfile.mock.calls[0][0].notification_preferences;
    expect(prefs).toMatchObject({ milestone_alerts: false, timezone: "Asia/Kuala_Lumpur", chat_head_enabled: false });
    await waitFor(() => expect(save).toBeDisabled());
  });

  it("shows reminders that were never saved as on, as the scheduler sends them (#183)", async () => {
    getProfile.mockResolvedValue({ ...PROFILE, notification_preferences: {} } as Profile);
    show("/settings#reminders");
    for (const name of ["Daily check-in reminder", "Weekly progress report", "Milestone alerts"]) {
      expect(await screen.findByRole("switch", { name })).toBeChecked();
    }
  });

  it("points from Reminders to the quiet hours that also pause them", async () => {
    show("/settings#reminders");
    fireEvent.click(await screen.findByRole("link", { name: "Set quiet hours" }));
    expect(await screen.findByRole("switch", { name: "Quiet hours" })).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Milestone alerts" })).not.toBeInTheDocument();
  });

  it("saves sharing choices with the privacy settings and the lock screen", async () => {
    show("/settings#sharing");
    fireEvent.click(await screen.findByRole("switch", { name: "Share journal entries" }));
    fireEvent.click(screen.getByRole("switch", { name: /Discreet notifications/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save what I share" }));

    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    const body = updateProfile.mock.calls[0][0];
    expect(body.privacy_settings).toEqual({ share_journal: true, share_check_ins: false, share_milestones: true });
    expect(body.notification_preferences).toMatchObject({ discreet_notifications: false, chat_head_enabled: false });
  });

  it("keeps starting over and deleting in their own region, apart from signing out", () => {
    show("/settings#account");
    const danger = screen.getByRole("region", { name: "Start over or leave" });
    expect(within(danger).getByRole("button", { name: "Start over" })).toBeInTheDocument();
    expect(within(danger).getByRole("button", { name: "Delete my account" })).toBeInTheDocument();
    expect(within(danger).queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    expect(screen.getByText("member@example.com")).toBeInTheDocument();
  });

  it("shows the sections in Tamil", () => {
    renderWithApp(
      <QueryClientProvider client={new QueryClient()}>
        <Settings />
      </QueryClientProvider>,
      { path: "/settings", language: "ta" },
    );
    expect(screen.getByRole("navigation", { name: "அமைப்புப் பகுதிகள்" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^நினைவூட்டல்கள்/ })).toBeInTheDocument();
  });
});

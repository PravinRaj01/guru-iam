import { act, fireEvent, renderHook, screen, waitFor } from "@testing-library/react-native";
import * as LocalAuthentication from "expo-local-authentication";
import { router } from "expo-router";
import * as ScreenCapture from "expo-screen-capture";
import { Appearance, AppState, Text, type AppStateStatus } from "react-native";

import { APP_LOCK_KEY, readLockSetting } from "@/lib/app-lock";
import { dialog } from "@/components/dialog";
import { deviceStorage } from "@/lib/storage";
import { useAuth } from "@/providers/auth-provider";
import { LANGUAGE_KEY } from "@/providers/language-provider";
import { THEME_KEY } from "@/providers/theme-provider";
import { Settings } from "@/screens/settings";
import { SettingsSection } from "@/screens/settings/section";
import type { SettingsSectionId } from "@/screens/settings/sections";
import { fakeApi, profile, Providers, renderWithProviders, saveSession, sessionResponse } from "@/test-utils";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

type Routes = Parameters<typeof fakeApi>[0];
const saved = {
  daily_reminder: false,
  daily_reminder_time: "08:00",
  timezone: "Asia/Kuala_Lumpur",
  chat_head_enabled: false,
};
function routes(overrides: Routes = {}): Routes {
  return {
    "GET /profiles/me": {
      body: profile({ pseudonym: "Kavi", addiction_type: "alcohol", notification_preferences: saved }),
    },
    "GET /ai/model": { body: { mode: "shared", available: true } },
    ...overrides,
  };
}

/** PATCH /profiles/me, keeping each body sent. */
function patches() {
  const sent: Record<string, unknown>[] = [];
  const handler = (body: unknown) => {
    sent.push(body as Record<string, unknown>);
    return { body: profile({ ...(body as object) }) };
  };
  return { sent, handler };
}

function Status() {
  return <Text testID="status">{useAuth().status}</Text>;
}

async function open(id: SettingsSectionId, overrides: Routes = {}) {
  const api = fakeApi(routes(overrides));
  await renderWithProviders(
    <>
      <Status />
      <SettingsSection id={id} />
    </>,
  );
  await waitFor(() => expect(screen.getByTestId("status").props.children).toBe("signedIn"));
  return api;
}

const pressSave = async (name: string) => {
  const button = await screen.findByRole("button", { name });
  await fireEvent.press(button);
};
const pickTime = async (label: string, hours: number, minutes: number) => {
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  await fireEvent(screen.getByTestId(`time-${label}`), "valueChange", {}, date);
};

let alert: jest.SpyInstance;
beforeEach(() => {
  saveSession();
  jest.mocked(router.push).mockClear();
  jest.mocked(LocalAuthentication.authenticateAsync).mockClear();
  alert = jest.spyOn(dialog, "alert").mockImplementation(() => {});
});
afterEach(() => alert.mockRestore());

const pressAlert = async (text: string) => {
  const buttons = (alert.mock.calls.at(-1)?.[2] ?? []) as { text?: string; onPress?: () => unknown }[];
  await act(async () => {
    await buttons.find((b) => b.text === text)?.onPress?.();
  });
};

describe("Settings list", () => {
  it("lists the web's seven sections and opens one", async () => {
    fakeApi(routes());
    await renderWithProviders(<Settings />);

    for (const name of [
      "Profile",
      "Appearance",
      "Reminders",
      "Coach and check-ins",
      "Sharing and privacy",
      "AI model and privacy",
      "Account",
    ]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    await fireEvent.press(screen.getByRole("button", { name: "Reminders" }));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/settings/[section]", params: { section: "reminders" } });
  });
});

describe("Appearance", () => {
  it("shows the saved mode and language as chosen", async () => {
    deviceStorage.setItem(THEME_KEY, "dark");
    await open("appearance");
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "System" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "English" })).toBeChecked();
  });

  it("applies and saves a new mode", async () => {
    const setColorScheme = jest.spyOn(Appearance, "setColorScheme");
    await open("appearance");

    await fireEvent.press(screen.getByRole("radio", { name: "Light" }));

    expect(setColorScheme).toHaveBeenLastCalledWith("light");
    expect(deviceStorage.getItem(THEME_KEY)).toBe("light");
  });

  it("switches the screen's words when Tamil is chosen", async () => {
    await open("appearance");
    await fireEvent.press(screen.getByRole("radio", { name: "தமிழ்" }));

    expect(deviceStorage.getItem(LANGUAGE_KEY)).toBe("ta");
    expect(screen.getByRole("header", { name: "மொழி" })).toBeTruthy();
  });
});

describe("Profile", () => {
  it("saves the name, focus and time zone, keeping the other saved preferences", async () => {
    const { sent, handler } = patches();
    await open("profile", { "PATCH /profiles/me": handler });

    const save = await screen.findByRole("button", { name: "Save my profile" });
    expect(save).toBeDisabled();
    expect(screen.getByLabelText("Display name").props.value).toBe("Kavi");

    await fireEvent.changeText(screen.getByLabelText("Display name"), "  Kavi R  ");
    await fireEvent(screen.getByLabelText("Recovery focus"), "valueChange", "smoking");
    await fireEvent(screen.getByLabelText("Time zone"), "valueChange", "Asia/Singapore");
    expect(screen.getByText("You have changes that aren't saved yet.")).toBeTruthy();
    await fireEvent.press(save);

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      pseudonym: "Kavi R",
      addiction_type: "smoking",
      notification_preferences: { ...saved, timezone: "Asia/Singapore" },
    });
    expect(await screen.findByText("Profile saved")).toBeTruthy();
  });

  it("says a save needs a connection when there isn't one", async () => {
    await open("profile", { "PATCH /profiles/me": new TypeError("Network request failed") });

    await fireEvent.changeText(await screen.findByLabelText("Display name"), "Kavi R");
    await pressSave("Save my profile");

    expect(await screen.findByText("Saving needs a connection. Check it and try again.")).toBeTruthy();
  });
});

describe("Reminders", () => {
  it("sets the daily reminder and the weekly report day and time", async () => {
    const { sent, handler } = patches();
    await open("reminders", { "PATCH /profiles/me": handler });

    // Off in the saved settings: its time is hidden until it's turned on.
    expect(screen.queryByTestId("time-Reminder time")).toBeNull();
    await fireEvent(await screen.findByRole("switch", { name: "Daily check-in reminder" }), "valueChange", true);
    await pickTime("Reminder time", 21, 30);
    await fireEvent(screen.getByLabelText("Report day"), "valueChange", "sunday");
    await pickTime("Report time", 18, 5);
    await pressSave("Save my reminders");

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].notification_preferences).toEqual({
      ...saved,
      daily_reminder: true,
      daily_reminder_time: "21:30",
      weekly_report: true,
      weekly_report_day: "sunday",
      weekly_report_time: "18:05",
      milestone_alerts: true,
      community_updates: true,
    });
    expect(await screen.findByText("Reminders saved")).toBeTruthy();
  });

  it("opens the coach's quiet hours", async () => {
    await open("reminders");
    await fireEvent.press(await screen.findByRole("button", { name: "Set quiet hours" }));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/settings/[section]", params: { section: "coach" } });
  });
});

describe("Coach", () => {
  it("sets quiet hours and how often the coach checks in", async () => {
    const { sent, handler } = patches();
    await open("coach", { "PATCH /profiles/me": handler });

    await fireEvent(await screen.findByLabelText("How often"), "valueChange", "low");
    await fireEvent(await screen.findByRole("switch", { name: "Quiet hours" }), "valueChange", true);
    await pickTime("From", 23, 0);
    await pickTime("To", 7, 0);
    await pressSave("Save coach settings");

    await waitFor(() => expect(sent).toHaveLength(1));
    // The web's chat-head choice isn't in the app, and stays as it was.
    expect(sent[0].notification_preferences).toEqual({
      ...saved,
      proactive_enabled: true,
      proactive_frequency: "low",
      quiet_hours_enabled: true,
      quiet_hours_start: "23:00",
      quiet_hours_end: "07:00",
    });
    expect(screen.getByText("What the coach can do")).toBeTruthy();
  });
});

describe("Sharing and privacy", () => {
  it("saves what supporters see and the discreet lock-screen text", async () => {
    const { sent, handler } = patches();
    await open("sharing", { "PATCH /profiles/me": handler });

    const discreet = await screen.findByRole("switch", { name: "Discreet notifications" });
    expect(discreet).toBeChecked();
    await fireEvent(screen.getByRole("switch", { name: "Share journal entries" }), "valueChange", true);
    await fireEvent(discreet, "valueChange", false);
    await pressSave("Save what I share");

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      privacy_settings: { share_journal: true, share_check_ins: false, share_milestones: true },
      notification_preferences: { ...saved, supporter_updates: false, discreet_notifications: false },
    });
  });
});

describe("App lock", () => {
  it("is off to start, and turns on once the phone confirms it's the owner", async () => {
    await open("sharing");
    const lock = await screen.findByRole("switch", { name: "Lock Guru" });
    expect(lock).not.toBeChecked();

    await fireEvent(lock, "valueChange", true);

    await waitFor(() => expect(screen.getByRole("switch", { name: "Lock Guru" })).toBeChecked());
    expect(LocalAuthentication.authenticateAsync).toHaveBeenCalledTimes(1);
    expect(readLockSetting()).toEqual({ on: true, after: 60 });
    expect(screen.getByRole("radio", { name: "After 1 minute away" })).toBeChecked();
    expect(ScreenCapture.enableAppSwitcherProtectionAsync).toHaveBeenCalled();

    await fireEvent.press(screen.getByRole("radio", { name: "Every time I come back" }));
    expect(readLockSetting()).toEqual({ on: true, after: 0 });
  });

  it("asks for a screen lock on the phone first", async () => {
    jest.mocked(LocalAuthentication.getEnrolledLevelAsync).mockResolvedValueOnce(0);
    await open("sharing");

    await fireEvent(await screen.findByRole("switch", { name: "Lock Guru" }), "valueChange", true);

    expect(await screen.findByText(/Set a screen lock on this phone first/)).toBeTruthy();
    expect(readLockSetting().on).toBe(false);
  });

  it("stays off when the check is cancelled", async () => {
    jest.mocked(LocalAuthentication.authenticateAsync).mockResolvedValueOnce({ success: false, error: "user_cancel" });
    await open("sharing");

    await fireEvent(await screen.findByRole("switch", { name: "Lock Guru" }), "valueChange", true);

    await waitFor(() => expect(LocalAuthentication.authenticateAsync).toHaveBeenCalled());
    expect(screen.getByRole("switch", { name: "Lock Guru" })).not.toBeChecked();
    expect(readLockSetting().on).toBe(false);
  });

  it("asks on open, and stays locked after a cancel until unlocked", async () => {
    deviceStorage.setItem(APP_LOCK_KEY, JSON.stringify({ on: true, after: 60 }));
    jest.mocked(LocalAuthentication.authenticateAsync).mockResolvedValueOnce({ success: false, error: "user_cancel" });
    await open("appearance");

    expect(screen.getByText("Guru is locked")).toBeTruthy();
    await waitFor(() => expect(LocalAuthentication.authenticateAsync).toHaveBeenCalledTimes(1));
    expect(screen.getByText("Guru is locked")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(screen.queryByText("Guru is locked")).toBeNull());
  });

  it("doesn't ask after a password sign-in when the saved session was refused", async () => {
    deviceStorage.setItem(APP_LOCK_KEY, JSON.stringify({ on: true, after: 60 }));
    saveSession({ expires_at: Math.floor(Date.now() / 1000) - 10 });
    fakeApi({
      "POST /auth/refresh": { status: 401, body: { detail: "Invalid refresh token" } },
      "POST /auth/login": { body: sessionResponse() },
      "GET /profiles/me": { body: profile() },
    });
    const { result } = await renderHook(() => useAuth(), { wrapper: Providers });
    await waitFor(() => expect(result.current.status).toBe("signedOut"));

    await act(() => result.current.signIn("kavi@example.com", "test-password"));

    expect(result.current.status).toBe("signedIn");
    expect(screen.queryByText("Guru is locked")).toBeNull();
  });

  it("locks again after the chosen time away, and not after a shorter one", async () => {
    deviceStorage.setItem(APP_LOCK_KEY, JSON.stringify({ on: true, after: 60 }));
    // AppState is a jest mock already: read the listeners the screen added.
    const listen = jest.mocked(AppState.addEventListener);
    listen.mockClear();
    const now = jest.spyOn(Date, "now");
    await open("appearance");
    await waitFor(() => expect(screen.queryByText("Guru is locked")).toBeNull());
    const listeners = listen.mock.calls
      .filter(([type]) => type === "change")
      .map(([, l]) => l as (s: AppStateStatus) => void);
    const change = (state: AppStateStatus) => act(() => listeners.forEach((l) => l(state)));

    now.mockReturnValue(1_000_000);
    await change("background");
    now.mockReturnValue(1_000_000 + 30_000);
    await change("active");
    expect(screen.queryByText("Guru is locked")).toBeNull();

    jest.mocked(LocalAuthentication.authenticateAsync).mockResolvedValueOnce({ success: false, error: "user_cancel" });
    await change("background");
    now.mockReturnValue(1_000_000 + 30_000 + 61_000);
    await change("active");
    expect(screen.getByText("Guru is locked")).toBeTruthy();

    now.mockRestore();
  });
});

describe("AI model", () => {
  it("sets up the member's own model in three steps, tests it, then switches", async () => {
    const saved: unknown[] = [];
    await open("ai", {
      "POST /ai/model/test": {
        body: {
          passed: true,
          checks: [
            { key: "address", label: "Address", required: true, ok: true, detail: "" },
            { key: "chat", label: "Chat", required: true, ok: true, detail: "" },
          ],
        },
      },
      "PUT /ai/model": (body) => (
        saved.push(body),
        {
          body: {
            mode: "own",
            available: true,
            base_url: "https://api.groq.com/openai/v1",
            chat_model: "openai/gpt-oss-120b",
            key_hint: "abcd",
          },
        }
      ),
    });

    expect(await screen.findByText("Shared models")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Use my own model" }));
    expect(screen.getByText("Step 1 of 3")).toBeTruthy();

    const next1 = screen.getByRole("button", { name: "Next: choose the models" });
    expect(next1).toBeDisabled();
    await fireEvent.press(screen.getByRole("button", { name: "Groq" }));
    expect(screen.getByLabelText("Address").props.value).toBe("https://api.groq.com/openai/v1");
    await fireEvent.changeText(screen.getByLabelText("API key"), "gsk_test_key_abcd");
    await fireEvent.press(next1);

    await fireEvent.changeText(screen.getByLabelText("Chat model"), "openai/gpt-oss-120b");
    await fireEvent.press(screen.getByRole("button", { name: "Next: test the connection" }));

    expect(screen.getByRole("button", { name: "Switch my AI to this model" })).toBeDisabled();
    await fireEvent.press(screen.getByRole("button", { name: "Test connection" }));
    expect(await screen.findByText("2 of 2 checks passed. Ready to switch.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Switch my AI to this model" }));

    await waitFor(() =>
      expect(saved).toEqual([
        { base_url: "https://api.groq.com/openai/v1", api_key: "gsk_test_key_abcd", chat_model: "openai/gpt-oss-120b" },
      ]),
    );
    expect(alert).toHaveBeenCalledWith("Switched", expect.any(String), undefined, { tone: "success" });
    expect(await screen.findByText("Your own model")).toBeTruthy();
    expect(screen.getByText("•••• abcd")).toBeTruthy();
  });

  it("keeps the switch off when a check fails", async () => {
    await open("ai", {
      "POST /ai/model/test": {
        body: {
          passed: false,
          checks: [{ key: "chat", label: "Chat", required: true, ok: false, detail: "401 Unauthorized" }],
        },
      },
    });

    await fireEvent.press(await screen.findByRole("button", { name: "Use my own model" }));
    await fireEvent.press(screen.getByRole("button", { name: "OpenAI" }));
    await fireEvent.changeText(screen.getByLabelText("API key"), "sk-test");
    await fireEvent.press(screen.getByRole("button", { name: "Next: choose the models" }));
    await fireEvent.changeText(screen.getByLabelText("Chat model"), "gpt-test");
    await fireEvent.press(screen.getByRole("button", { name: "Next: test the connection" }));
    await fireEvent.press(screen.getByRole("button", { name: "Test connection" }));

    expect(await screen.findByText("401 Unauthorized")).toBeTruthy();
    expect(screen.getByText("0 of 1 checks passed. Fix what failed, then test again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Switch my AI to this model" })).toBeDisabled();
  });

  it("goes back to the shared models after asking", async () => {
    const api = await open("ai", {
      "GET /ai/model": {
        body: {
          mode: "own",
          available: true,
          base_url: "https://llm.example.com/v1",
          chat_model: "m",
          key_hint: "wxyz",
        },
      },
      "DELETE /ai/model": { body: { mode: "shared", available: true } },
    });

    await fireEvent.press(await screen.findByRole("button", { name: "Go back to the shared models" }));
    expect(api.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
    await pressAlert("Yes, use the shared models");

    expect(await screen.findByText("Shared models")).toBeTruthy();
    expect(alert).toHaveBeenLastCalledWith("Back on the shared models", expect.any(String), undefined, {
      tone: "success",
    });
  });
});

describe("Account", () => {
  it("shows who is signed in and signs out", async () => {
    await open("account", { "POST /auth/logout": { status: 204 } });
    expect(screen.getByText("kavi@example.com")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => expect(screen.getByTestId("status").props.children).toBe("signedOut"));
  });

  it("starts over after naming what goes, and returns to onboarding", async () => {
    const api = await open("account", {
      "POST /profiles/me/reset": { body: profile({ onboarding_completed: false }) },
    });

    await fireEvent.press(screen.getByRole("button", { name: "Start over" }));
    const [title, body] = alert.mock.calls[0];
    expect(title).toBe("Start over?");
    expect(body).toContain("This clears all of your progress:");
    expect(api.mock.calls.some(([url]) => String(url).includes("/reset"))).toBe(false);

    await pressAlert("Yes, start over");

    await waitFor(() => expect(screen.getByTestId("status").props.children).toBe("onboarding"));
  });

  it("deletes the account after warning it can't be undone, then signs out", async () => {
    const api = await open("account", { "DELETE /auth/me": { status: 204 } });

    await fireEvent.press(screen.getByRole("button", { name: "Delete my account" }));
    const [title, body] = alert.mock.calls[0];
    expect(title).toBe("Delete your account?");
    expect(body).toContain("This can't be undone.");

    await pressAlert("Yes, delete everything");

    await waitFor(() => expect(screen.getByTestId("status").props.children).toBe("signedOut"));
    expect(api).toHaveBeenCalledWith(
      expect.stringContaining("/auth/me"),
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("stays signed in and says so when the delete fails", async () => {
    await open("account", { "DELETE /auth/me": { status: 500, body: { detail: "Server error" } } });

    await fireEvent.press(screen.getByRole("button", { name: "Delete my account" }));
    await pressAlert("Yes, delete everything");

    await waitFor(() => expect(alert).toHaveBeenLastCalledWith("Error", "Server error", undefined, { tone: "error" }));
    expect(screen.getByTestId("status").props.children).toBe("signedIn");
  });
});

import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderHook, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { Linking } from "react-native";

import { useAuth } from "@/providers/auth-provider";
import { PushSettings } from "@/screens/settings/push";
import { PushCard } from "@/screens/today/push-card";
import { fakeApi, profile, Providers, renderWithProviders, saveSession } from "@/test-utils";

type State = {
  permission: object;
  token: string | null;
  answer: object;
  lastResponse: unknown;
  tapped: ((response: unknown) => void)[];
};
const notifications = () => (jest.requireMock("expo-notifications") as { __state: State }).__state;
const GRANTED = { granted: true, status: "granted", canAskAgain: true };
const TOKEN = "ExponentPushToken[test-phone-token]";
const tap = (url: string) => ({
  actionIdentifier: "default",
  notification: { request: { content: { data: { url } } } },
});

beforeEach(async () => {
  await AsyncStorage.clear();
  saveSession();
  jest.mocked(router.push).mockClear();
});

const signedIn = (extra: Record<string, unknown> = {}) =>
  fakeApi({
    "GET /profiles/me": { body: profile() },
    "GET /notifications": { body: { items: [], unread: 0 } },
    "POST /push/devices": { status: 204 },
    ...extra,
  } as Parameters<typeof fakeApi>[0]);

const registered = (api: jest.Mock) =>
  api.mock.calls.some(([url, init]) => String(url).endsWith("/push/devices") && init?.method === "POST");

describe("push on this phone", () => {
  it("saves this phone's token on start once notifications are allowed", async () => {
    notifications().permission = GRANTED;
    const api = signedIn();
    await renderWithProviders(<PushCard />);

    await waitFor(() => expect(registered(api)).toBe(true));
    expect(screen.queryByRole("button", { name: "Turn on notifications" })).toBeNull();
  });

  it("opens the screen of a notification that started the app, once signed in", async () => {
    notifications().lastResponse = tap("/check-in");
    signedIn();
    await renderWithProviders(<PushCard />);

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/check-in"));
    expect(notifications().lastResponse).toBeNull();
  });

  it("opens the screen of a notification tapped while the app is open", async () => {
    signedIn();
    await renderWithProviders(<PushCard />);
    await waitFor(() => expect(notifications().tapped.length).toBe(1));

    await act(async () => notifications().tapped[0](tap("/ai-agent?conversation=c1")));

    expect(router.push).toHaveBeenCalledWith({ pathname: "/coach", params: { conversation: "c1" } });
  });
});

describe("the card on Today", () => {
  it("asks with a reason, then turns notifications on and goes away", async () => {
    const api = signedIn();
    await renderWithProviders(<PushCard />);

    expect(await screen.findByRole("header", { name: "Reminders on this phone" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Turn on notifications" }));

    await waitFor(() => expect(registered(api)).toBe(true));
    expect(screen.queryByRole("header", { name: "Reminders on this phone" })).toBeNull();
  });

  it("goes away for good after Not now", async () => {
    const api = signedIn();
    await renderWithProviders(<PushCard />);

    await fireEvent.press(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("header", { name: "Reminders on this phone" })).toBeNull();
    expect(registered(api)).toBe(false);

    // Remembered on the phone, so the card stays away next time too.
    expect(await AsyncStorage.getItem("guru.push-asked")).toBe("1");
  });

  it("says so when the phone can't be saved", async () => {
    signedIn({ "POST /push/devices": new TypeError("Network request failed") });
    await renderWithProviders(<PushCard />);

    await fireEvent.press(await screen.findByRole("button", { name: "Turn on notifications" }));

    expect(
      await screen.findByText("Couldn't turn on notifications. Check your connection and try again."),
    ).toBeTruthy();
  });

  it("blames the phone, not the connection, when the phone gets no push token", async () => {
    notifications().token = null;
    const api = signedIn();
    await renderWithProviders(<PushCard />);

    await fireEvent.press(await screen.findByRole("button", { name: "Turn on notifications" }));

    expect(
      await screen.findByText("This phone couldn't get a notification address from Google. Try again later."),
    ).toBeTruthy();
    expect(registered(api)).toBe(false);
  });
});

describe("Settings → Push notifications", () => {
  it("sends a test once they're on", async () => {
    notifications().permission = GRANTED;
    signedIn({ "POST /push/test": { body: { success: true, message: "Notification sent" } } });
    await renderWithProviders(<PushSettings />);

    await fireEvent.press(await screen.findByRole("button", { name: "Send a test notification" }));

    expect(await screen.findByText("Sent. It should arrive in a few seconds.")).toBeTruthy();
  });

  it("isn't on while the phone allows them but isn't connected, and connects on request", async () => {
    notifications().permission = GRANTED;
    notifications().token = null;
    const api = signedIn();
    await renderWithProviders(<PushSettings />);

    expect(await screen.findByText("Allowed on this phone, but not connected to Guru yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send a test notification" })).toBeNull();

    notifications().token = TOKEN;
    await fireEvent.press(screen.getByRole("button", { name: "Connect this phone" }));

    expect(await screen.findByText(/On for this phone/)).toBeTruthy();
    expect(registered(api)).toBe(true);
    expect(screen.getByRole("button", { name: "Send a test notification" })).toBeTruthy();
  });

  it("says to connect the phone when the API has no phone to test", async () => {
    notifications().permission = GRANTED;
    signedIn({ "POST /push/test": { status: 404, body: { detail: "Turn on notifications first." } } });
    await renderWithProviders(<PushSettings />);

    await fireEvent.press(await screen.findByRole("button", { name: "Send a test notification" }));

    expect(
      await screen.findByText("This phone isn't connected to Guru. Connect it, then send the test again."),
    ).toBeTruthy();
  });

  it("points to the phone's settings when the phone blocks them", async () => {
    notifications().permission = { granted: false, status: "denied", canAskAgain: false };
    const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue();
    signedIn();
    await renderWithProviders(<PushSettings />);

    expect(await screen.findByText(/Blocked in the phone's settings/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn on notifications" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Open phone settings" }));
    expect(openSettings).toHaveBeenCalled();
  });
});

describe("signing out", () => {
  it("removes this phone's token while the session still works", async () => {
    await AsyncStorage.setItem("guru.push-token", TOKEN);
    const api = signedIn({
      [`DELETE /push/devices/${encodeURIComponent(TOKEN)}`]: { status: 204 },
      "POST /auth/logout": { status: 204 },
    });
    const { result } = await renderHook(() => useAuth(), { wrapper: Providers });
    await waitFor(() => expect(result.current.status).toBe("signedIn"));

    await act(() => result.current.signOut());

    const order = api.mock.calls.map(([url]) => new URL(String(url)).pathname);
    const removed = order.findIndex((p) => p.startsWith("/api/v1/push/devices/"));
    expect(removed).toBeGreaterThan(-1);
    expect(removed).toBeLessThan(order.indexOf("/api/v1/auth/logout"));
    expect(await AsyncStorage.getItem("guru.push-token")).toBeNull();
  });
});

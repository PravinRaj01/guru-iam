import { fireEvent, screen } from "@testing-library/react-native";
import { subDays } from "date-fns";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";

import { Today } from "@/screens/today";
import { dialog } from "@/components/dialog";
import { PROFILE_KEY } from "@/providers/auth-provider";
import { fakeApi, profile, renderWithProviders, saveSession, testQueryClient } from "@/test-utils";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

const now = new Date();
const checkIn = (overrides: Record<string, unknown> = {}) => ({
  id: "c1",
  user_id: "user-1",
  mood: "Great",
  urge_intensity: 2,
  notes: null,
  created_at: now.toISOString(),
  ...overrides,
});

/** The API Today reads, with each part replaceable. */
function routes(overrides: Record<string, unknown> = {}) {
  return {
    "GET /profiles/me": {
      body: profile({ sobriety_start_date: subDays(now, 10).toISOString(), current_streak: 3, longest_streak: 5 }),
    },
    "GET /check-ins": { body: [] },
    "GET /goals": { body: [] },
    "GET /goal-completions": { body: [] },
    "GET /coping-uses": { body: [] },
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

beforeEach(() => {
  saveSession();
  jest.mocked(router.push).mockClear();
});

describe("Today", () => {
  it("greets the member and shows their days sober", async () => {
    fakeApi(routes());
    await renderWithProviders(<Today />);

    expect(await screen.findByRole("header", { name: /, Kavi$/ })).toBeTruthy();
    expect(screen.getByLabelText("10 days")).toBeTruthy();
    expect(screen.getByText("Next: 1 Month")).toBeTruthy();
  });

  it("opens the crisis lines from beside the greeting", async () => {
    fakeApi(routes());
    await renderWithProviders(<Today />);

    await fireEvent.press(await screen.findByRole("button", { name: "Get help now" }));
    expect(router.push).toHaveBeenCalledWith("/crisis-help");
  });

  it("greets without a name when there isn't one", async () => {
    fakeApi(
      routes({ "GET /profiles/me": { body: profile({ pseudonym: null, sobriety_start_date: now.toISOString() }) } }),
    );
    await renderWithProviders(<Today />);

    expect(await screen.findByRole("header", { name: /^Good (morning|afternoon|evening)$/ })).toBeTruthy();
  });

  it("asks for today's check-in when there isn't one", async () => {
    fakeApi(routes());
    await renderWithProviders(<Today />);

    expect(await screen.findByText("no check-in yet today")).toBeTruthy();
    expect(screen.getByText("0 of 3 done")).toBeTruthy();
    expect(screen.getByText("Check in today to start a streak.")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Check in" }));
    expect(router.push).toHaveBeenCalledWith("/check-in");
  });

  it("opens the share sheet from Share Milestone", async () => {
    fakeApi(routes());
    await renderWithProviders(<Today />);

    await fireEvent.press(await screen.findByRole("button", { name: "Share Milestone" }));
    expect(router.push).toHaveBeenCalledWith("/share-milestone");
  });

  it("ticks the check-in off and shows the streak and mood once done", async () => {
    fakeApi(routes({ "GET /check-ins": { body: [checkIn()] } }));
    await renderWithProviders(<Today />);

    expect(await screen.findByText("checked in today")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Check in, done" })).toBeTruthy();
    expect(screen.getByText("1 of 3 done")).toBeTruthy();
    expect(screen.getByText("Best: 5 days")).toBeTruthy();
    expect(screen.getByText("😊 Great")).toBeTruthy();
  });

  it("doesn't count a streak whose last check-in was days ago", async () => {
    fakeApi(routes({ "GET /check-ins": { body: [checkIn({ created_at: subDays(now, 3).toISOString() })] } }));
    await renderWithProviders(<Today />);

    expect(await screen.findByText("Check in today to start a streak.")).toBeTruthy();
  });

  it("names the next goal and opens Goals in the Recovery tab", async () => {
    fakeApi(
      routes({
        "GET /goals": { body: [{ id: "g1", user_id: "user-1", title: "Walk 20 minutes", completed: false }] },
      }),
    );
    await renderWithProviders(<Today />);

    const goal = await screen.findByRole("button", { name: "Goal: Walk 20 minutes" });
    await fireEvent.press(goal);
    expect(router.push).toHaveBeenCalledWith({ pathname: "/recovery", params: { tab: "goals" } });
    expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled();
  });

  it("shows what was saved on the phone, and says so, when offline", async () => {
    // What the saved cache restores on opening the app without signal.
    const queryClient = testQueryClient();
    queryClient.setQueryData(PROFILE_KEY, profile({ sobriety_start_date: subDays(now, 10).toISOString() }));
    const offline = new TypeError("Network request failed");
    fakeApi(
      routes({
        "GET /profiles/me": offline,
        "GET /check-ins": offline,
        "GET /goals": offline,
        "GET /goal-completions": offline,
        "GET /coping-uses": offline,
      }),
    );
    await renderWithProviders(<Today />, { queryClient });

    expect(await screen.findByText("You're offline. This is what was saved on this phone.")).toBeTruthy();
    expect(screen.getByLabelText("10 days")).toBeTruthy();
  });

  it("offers to try again when the profile can't load", async () => {
    const api = fakeApi(routes({ "GET /profiles/me": new TypeError("Network request failed") }));
    await renderWithProviders(<Today />);

    expect(await screen.findByText("Couldn't load this")).toBeTruthy();
    // Help stays there even without the profile.
    expect(screen.getByRole("button", { name: "Get help now" })).toBeTruthy();
    const calls = api.mock.calls.length;
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(api.mock.calls.length).toBeGreaterThan(calls);
  });

  it("asks before recording a relapse, then records it", async () => {
    const alert = jest.spyOn(dialog, "alert");
    const api = fakeApi(routes({ "POST /relapses": { body: { id: "r1" } } }));
    await renderWithProviders(<Today />);

    await fireEvent.press(await screen.findByRole("button", { name: "I Relapsed" }));
    const [title, , buttons] = alert.mock.calls[0];
    expect(title).toBe("Record a Relapse?");
    expect(api).not.toHaveBeenCalledWith(
      expect.stringContaining("/relapses"),
      expect.objectContaining({ method: "POST" }),
    );

    await buttons?.find((b) => b.style === "destructive")?.onPress?.();
    expect(api).toHaveBeenCalledWith(expect.stringContaining("/relapses"), expect.objectContaining({ method: "POST" }));
    alert.mockRestore();
  });
});

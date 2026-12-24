import { act, fireEvent, renderHook, screen, waitFor } from "@testing-library/react-native";
import { subDays } from "date-fns";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";

import { dateLocales } from "@guru/shared/i18n";

import { axisFor, niceMax } from "@/components/trend-chart";
import { useLevelUp } from "@/lib/use-level-up";
import { LevelUp } from "@/screens/level-up";
import { Progress } from "@/screens/progress";
import { fakeApi, profile, Providers, renderWithProviders, saveSession } from "@/test-utils";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

const now = new Date();
const checkIn = (id: string, daysAgo: number, mood: string, urge: number, notes: string | null = null) => ({
  id,
  user_id: "user-1",
  mood,
  urge_intensity: urge,
  notes,
  created_at: subDays(now, daysAgo).toISOString(),
});
const achievement = (id: string, category: string, requirements: Record<string, number>, earned: string | null) => ({
  id,
  title: `Title ${id}`,
  description: "",
  icon: "Star",
  category,
  requirements,
  xp_reward: 50,
  created_at: null,
  earned_at: earned,
});
const relapse = (id: string, daysAgo: number, notes: string) => ({
  id,
  user_id: "user-1",
  relapse_date: subDays(now, daysAgo).toISOString(),
  notes,
  triggers: ["stress"],
  created_at: subDays(now, daysAgo).toISOString(),
});

type Routes = Parameters<typeof fakeApi>[0];
function routes(overrides: Routes = {}): Routes {
  return {
    "GET /profiles/me": { body: profile({ xp: 250, level: 2, level_celebrated: 2 }) },
    "GET /notifications": { body: [] },
    "GET /check-ins": { body: [checkIn("c1", 0, "Great", 2, "Walked it off"), checkIn("c2", 1, "Okay", 6)] },
    "GET /biometric-logs": { body: [] },
    "GET /goal-completions": { body: [] },
    "GET /relapses": { body: [] },
    "GET /journal-entries": { body: [] },
    "POST /achievements/evaluate": { body: [] },
    "GET /achievements": {
      body: [
        achievement("a1", "check_in", { check_ins: 1 }, now.toISOString()),
        achievement("a2", "check_in", { check_ins: 10 }, null),
        achievement("a3", "journal", { journal_entries: 5 }, null),
      ],
    },
    "GET /achievements/progress": {
      body: { check_ins: 7, completed_goals: 0, journal_entries: 1, days_sober: 10, streak: 2 },
    },
    ...overrides,
  };
}

const ask = (params: Record<string, string> = {}) => jest.mocked(useLocalSearchParams).mockReturnValue(params);

beforeEach(() => {
  saveSession();
  ask();
  jest.mocked(router.push).mockClear();
  jest.mocked(router.back).mockClear();
});

describe("Progress page", () => {
  it("sums up the range from the check-ins", async () => {
    fakeApi(routes());
    await renderWithProviders(<Progress />);

    expect(await screen.findByText("of 30 days")).toBeTruthy();
    expect(screen.getByText("From 2 check-ins")).toBeTruthy();
    expect(screen.getAllByText("🙂 Good").length).toBeGreaterThan(0); // (5 + 3) / 2
    expect(screen.getByText("4/10")).toBeTruthy();
    expect(screen.getByText("Highest: 6/10")).toBeTruthy();
    expect(screen.getByText("Average: 🙂 Good")).toBeTruthy();
  });

  it("asks for a range again when it changes", async () => {
    const api = fakeApi(routes());
    await renderWithProviders(<Progress />);
    await screen.findByText("of 30 days");

    await fireEvent.press(screen.getByRole("radio", { name: "7 days" }));

    expect(await screen.findByText("of 7 days")).toBeTruthy();
    const asked = api.mock.calls.map(([url]) => String(url)).filter((u) => u.includes("/check-ins?"));
    expect(asked.length).toBeGreaterThanOrEqual(2);
  });

  it("reads a tapped day on a chart", async () => {
    fakeApi(routes());
    await renderWithProviders(<Progress />);
    const chart = await screen.findByLabelText("Urge strength (0–10). Average: 4/10");

    await act(async () => {
      fireEvent(chart, "layout", { nativeEvent: { layout: { width: 344, height: 176 } } });
    });
    // The last of 30 slots is today, at the right-hand edge.
    await fireEvent.press(chart, { nativeEvent: { locationX: 340 } });

    const today = new Intl.DateTimeFormat(dateLocales.en, { day: "numeric", month: "short" }).format(now);
    expect(screen.getByText(`${today}: 2/10`)).toBeTruthy();
  });

  it("shows the charts as a table", async () => {
    fakeApi(routes());
    await renderWithProviders(<Progress />);
    await screen.findByText("of 30 days");

    await fireEvent.press(screen.getByRole("button", { name: "Show as a table" }));

    expect(screen.getByText("Date")).toBeTruthy();
    expect(screen.getByText("😊 Great")).toBeTruthy();
    expect(screen.getByText("6/10")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show as charts" })).toBeTruthy();
  });

  it("opens the Health page when there are no health readings yet", async () => {
    fakeApi(routes());
    await renderWithProviders(<Progress />);

    await fireEvent.press(await screen.findByRole("button", { name: "Connect your health data" }));

    expect(router.setParams).toHaveBeenCalledWith({ tab: "health" });
  });

  it("charts health readings when there are some", async () => {
    fakeApi(
      routes({
        "GET /biometric-logs": {
          body: [
            {
              id: "b1",
              user_id: "user-1",
              heart_rate: 62,
              sleep_hours: 7.5,
              steps: 8000,
              stress_level: null,
              hrv: null,
              blood_oxygen: null,
              source: "fitbit",
              notes: null,
              logged_at: now.toISOString(),
              created_at: now.toISOString(),
            },
          ],
        },
      }),
    );
    await renderWithProviders(<Progress />);

    expect(await screen.findByText("Average: 7.5 h")).toBeTruthy();
    expect(screen.getByText("Average: 62 bpm")).toBeTruthy();
    expect(screen.getByText("Average: 8,000")).toBeTruthy();
  });

  it("opens a day of the month", async () => {
    fakeApi(routes());
    await renderWithProviders(<Progress />);
    const label = new Intl.DateTimeFormat(dateLocales.en, { day: "numeric", month: "long" }).format(now);

    await fireEvent.press(await screen.findByRole("button", { name: `${label}: Check-in` }));

    expect(screen.getByText("Walked it off")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next month" }).props.accessibilityState).toMatchObject({
      disabled: true,
    });
  });

  it("lists setbacks, three at first", async () => {
    fakeApi(
      routes({
        "GET /relapses": {
          body: [
            relapse("r1", 2, "Party"),
            relapse("r2", 20, "Work"),
            relapse("r3", 40, "Alone"),
            relapse("r4", 60, "Old"),
          ],
        },
      }),
    );
    await renderWithProviders(<Progress />);

    expect(await screen.findByText("Party")).toBeTruthy();
    expect(screen.queryByText("Old")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Show all (4)" }));
    expect(screen.getByText("Old")).toBeTruthy();
  });
});

describe("Achievements page", () => {
  it("opens from a milestone link and shows the level and what's next", async () => {
    ask({ tab: "achievements" });
    fakeApi(routes());
    await renderWithProviders(<Progress />);

    expect(await screen.findByText("Level 2")).toBeTruthy();
    expect(screen.getByText("50 of 300 XP")).toBeTruthy();
    expect(screen.getByText("250 XP to level 3")).toBeTruthy();
    expect(await screen.findByText("1 of 3 earned")).toBeTruthy();
    // Next up: 7 of 10 check-ins beats 1 of 5 journal entries.
    expect(screen.getAllByText("Title a2").length).toBe(2);
    expect(screen.getAllByText("7 of 10").length).toBe(2);
    expect(screen.getByText("Your first check-in")).toBeTruthy();
  });
});

describe("awards on opening Achievements", () => {
  it("refreshes the profile when something new was earned", async () => {
    ask({ tab: "achievements" });
    const api = fakeApi(routes({ "POST /achievements/evaluate": { body: ["a2"] } }));
    await renderWithProviders(<Progress />);
    await screen.findByText("1 of 3 earned");

    const profileReads = () =>
      api.mock.calls.filter(([u, init]) => String(u).endsWith("/profiles/me") && (init?.method ?? "GET") === "GET");
    await waitFor(() => expect(profileReads().length).toBeGreaterThanOrEqual(2));
  });
});

describe("level up", () => {
  const claims = (api: ReturnType<typeof fakeApi>) =>
    api.mock.calls.filter(([u]) => String(u).endsWith("/profiles/me/level-up")).length;

  it("claims a new level once and opens the moment", async () => {
    let level = 3;
    const api = fakeApi(
      routes({
        "GET /profiles/me": () => ({ body: profile({ xp: 520, level: 3, level_celebrated: level === 3 ? 2 : 3 }) }),
        "POST /profiles/me/level-up": () => ((level = 4), { body: { celebrate: true, from_level: 2, to_level: 3 } }),
      }),
    );
    await act(async () => {
      renderHook(() => useLevelUp(), { wrapper: ({ children }) => <Providers>{children}</Providers> });
    });

    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith({ pathname: "/level-up", params: { from: "2", to: "3" } }),
    );
    expect(claims(api)).toBe(1);
    expect(api.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
  });

  it("stays quiet when another device already showed the moment", async () => {
    const api = fakeApi(
      routes({
        "GET /profiles/me": { body: profile({ xp: 520, level: 3, level_celebrated: 2 }) },
        "POST /profiles/me/level-up": { body: { celebrate: false, from_level: 3, to_level: 3 } },
      }),
    );
    await act(async () => {
      renderHook(() => useLevelUp(), { wrapper: ({ children }) => <Providers>{children}</Providers> });
    });

    await waitFor(() => expect(claims(api)).toBe(1));
    expect(router.push).not.toHaveBeenCalled();
  });

  it("does nothing while the level is already celebrated", async () => {
    const api = fakeApi(routes());
    await act(async () => {
      renderHook(() => useLevelUp(), { wrapper: ({ children }) => <Providers>{children}</Providers> });
    });
    await waitFor(() => expect(api.mock.calls.some(([u]) => String(u).endsWith("/profiles/me"))).toBe(true));

    expect(claims(api)).toBe(0);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("celebrates with a haptic and goes back", async () => {
    ask({ from: "2", to: "3" });
    fakeApi(routes());
    await renderWithProviders(<LevelUp />);

    expect(screen.getByLabelText("You've reached level 3")).toBeTruthy();
    expect(Haptics.impactAsync).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));
    expect(router.back).toHaveBeenCalled();
  });
});

describe("chart axis", () => {
  it("rounds the top up to a number that reads well", () => {
    expect(niceMax(7.5)).toBe(10);
    expect(niceMax(8000)).toBe(10000);
    expect(niceMax(2300)).toBe(2500);
  });

  it("pads heart rate either side of the readings", () => {
    expect(axisFor([60, 70], "padded")).toEqual({ min: 55, max: 75, ticks: [55, 65, 75] });
  });
});

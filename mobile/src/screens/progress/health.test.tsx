import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import * as WebBrowser from "expo-web-browser";
import { AppState, Linking, Platform } from "react-native";
import * as HC from "react-native-health-connect";

import { inSystemSheet } from "@/lib/app-lock";
import { dialog } from "@/components/dialog";
import { Health } from "@/screens/progress/health";
import {
  daysToRead,
  FIRST_SYNC_DAYS,
  PHONE_HEALTH_KEY,
  syncIfDue,
  useHealthAutoSync,
} from "@/screens/progress/use-phone-health";
import { fakeApi, renderWithProviders, testQueryClient } from "@/test-utils";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

const hc = jest.mocked(HC);
const HOUR = 3_600_000;
const READS = (["Steps", "SleepSession", "RestingHeartRate", "HeartRateVariabilityRmssd"] as const).map(
  (recordType) => ({ accessType: "read" as const, recordType }),
);

const link = (overrides: Record<string, unknown> = {}) => ({
  connected: true,
  connected_at: "2026-12-20T08:00:00Z",
  last_synced_at: null,
  ai_consent_at: "2026-12-20T08:00:00Z",
  ai_uses_readings: true,
  ...overrides,
});
const NOT_LINKED = {
  connected: false,
  connected_at: null,
  last_synced_at: null,
  ai_consent_at: null,
  ai_uses_readings: false,
};
const google = (overrides: Record<string, unknown> = {}) => ({
  available: true,
  connected: false,
  status: null,
  granted_scopes: [],
  readings: [],
  connected_at: null,
  last_synced_at: null,
  ai_consent_at: null,
  ai_uses_readings: false,
  ...overrides,
});
const row = (overrides: Record<string, unknown> = {}) => ({
  id: "r1",
  user_id: "user-1",
  heart_rate: null,
  sleep_hours: null,
  steps: null,
  stress_level: null,
  hrv: null,
  blood_oxygen: null,
  source: "health_connect",
  notes: null,
  logged_at: new Date().toISOString(),
  created_at: new Date().toISOString(),
  ...overrides,
});

type Routes = Parameters<typeof fakeApi>[0];
const routes = (overrides: Routes = {}): Routes => ({
  "GET /wearables/phone/health_connect": { body: NOT_LINKED },
  "GET /wearables/connection": { body: google() },
  "GET /ai/model": { body: { mode: "shared", available: true } },
  ...overrides,
});

let alert: jest.SpyInstance;
const pressAlert = async (text: string) => {
  const buttons = (alert.mock.calls.at(-1)?.[2] ?? []) as { text?: string; onPress?: () => unknown }[];
  await act(async () => {
    await buttons.find((b) => b.text === text)?.onPress?.();
  });
};

beforeEach(() => {
  jest.replaceProperty(Platform, "OS", "android");
  alert = jest.spyOn(dialog, "alert").mockImplementation(() => {});
  hc.getSdkStatus.mockResolvedValue(3);
  hc.getGrantedPermissions.mockResolvedValue(READS);
  hc.requestPermission.mockResolvedValue(READS);
  hc.aggregateRecord.mockResolvedValue({ dataOrigins: [], COUNT_TOTAL: 0 } as never);
  hc.readRecords.mockResolvedValue({ records: [] } as never);
});
afterEach(() => jest.restoreAllMocks());

describe("daysToRead", () => {
  const now = Date.parse("2026-12-24T12:00:00Z");
  it("reads two weeks the first time, then the days since plus two", () => {
    expect(daysToRead(null, now)).toBe(FIRST_SYNC_DAYS);
    expect(daysToRead("2026-12-24T11:00:00Z", now)).toBe(3);
    expect(daysToRead("2026-12-19T12:00:00Z", now)).toBe(7);
    expect(daysToRead("2026-11-01T12:00:00Z", now)).toBe(FIRST_SYNC_DAYS);
  });
});

describe("syncIfDue", () => {
  it("does nothing until the member connects", async () => {
    const api = fakeApi(routes());
    expect(await syncIfDue(testQueryClient())).toBeNull();
    expect(api.mock.calls.map(([url]) => url)).toEqual([expect.stringContaining("/wearables/phone/health_connect")]);
  });

  it("waits a few hours between syncs", async () => {
    fakeApi(
      routes({ "GET /wearables/phone/health_connect": { body: link({ last_synced_at: new Date().toISOString() }) } }),
    );
    expect(await syncIfDue(testQueryClient())).toBeNull();
  });

  it("does nothing when Health Connect allows nothing", async () => {
    hc.getGrantedPermissions.mockResolvedValueOnce([]);
    fakeApi(routes({ "GET /wearables/phone/health_connect": { body: link() } }));
    expect(await syncIfDue(testQueryClient())).toBeNull();
  });

  it("sends the days due and keeps the new sync time", async () => {
    const lastSync = new Date(Date.now() - 5 * HOUR).toISOString();
    const sent: unknown[] = [];
    fakeApi(
      routes({
        "GET /wearables/phone/health_connect": { body: link({ last_synced_at: lastSync }) },
        "POST /wearables/phone/health_connect/days": (body) => {
          sent.push(body);
          return { body: { saved: [], last_synced_at: "2026-12-24T12:00:00Z" } };
        },
      }),
    );
    const client = testQueryClient();

    expect(await syncIfDue(client)).toEqual({ saved: [], last_synced_at: "2026-12-24T12:00:00Z" });
    expect((sent[0] as { days: unknown[] }).days).toHaveLength(3);
    expect(client.getQueryData<{ last_synced_at: string }>(PHONE_HEALTH_KEY)?.last_synced_at).toBe(
      "2026-12-24T12:00:00Z",
    );
  });

  it("forgets the link when the server no longer has it", async () => {
    fakeApi(
      routes({
        "GET /wearables/phone/health_connect": { body: link() },
        "POST /wearables/phone/health_connect/days": {
          status: 404,
          body: { detail: "Connect this phone's health app first." },
        },
      }),
    );
    const client = testQueryClient();
    await expect(syncIfDue(client)).rejects.toThrow("Connect this phone's health app first.");
    expect(client.getQueryState(PHONE_HEALTH_KEY)?.isInvalidated).toBe(true);
  });

  it("never runs on iOS until HealthKit comes", async () => {
    jest.replaceProperty(Platform, "OS", "ios");
    const api = fakeApi(routes());
    expect(await syncIfDue(testQueryClient())).toBeNull();
    expect(api).not.toHaveBeenCalled();
  });
});

describe("useHealthAutoSync", () => {
  function Probe() {
    useHealthAutoSync();
    return null;
  }

  it("syncs on opening, and on coming back once a few hours have passed", async () => {
    const posts: unknown[] = [];
    fakeApi(
      routes({
        "GET /wearables/phone/health_connect": { body: link() },
        "POST /wearables/phone/health_connect/days": (body) => {
          posts.push(body);
          return { body: { saved: [], last_synced_at: new Date().toISOString() } };
        },
      }),
    );
    const listen = jest.mocked(AppState.addEventListener);
    const before = listen.mock.calls.length;
    const client = testQueryClient();
    await renderWithProviders(<Probe />, { queryClient: client });
    await waitFor(() => expect(posts).toHaveLength(1));
    const onChange = listen.mock.calls.slice(before).find(([event]) => event === "change")?.[1] as (
      state: string,
    ) => void;

    // Straight back: it synced just now.
    await act(async () => onChange("active"));
    expect(posts).toHaveLength(1);

    // Back six hours later: due again.
    client.setQueryData(PHONE_HEALTH_KEY, link({ last_synced_at: new Date(Date.now() - 6 * HOUR).toISOString() }));
    await act(async () => onChange("active"));
    await waitFor(() => expect(posts).toHaveLength(2));
  });
});

describe("Health page", () => {
  it("says Apple Health is coming on iOS", async () => {
    jest.replaceProperty(Platform, "OS", "ios");
    fakeApi(routes());
    await renderWithProviders(<Health />);
    expect(await screen.findByText("Apple Health: coming soon.")).toBeTruthy();
  });

  it("sends the member to Google Play when Health Connect is missing", async () => {
    hc.getSdkStatus.mockResolvedValue(1);
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    fakeApi(routes());
    await renderWithProviders(<Health />);

    await fireEvent.press(await screen.findByRole("button", { name: "Get Health Connect" }));

    expect(open).toHaveBeenCalledWith("market://details?id=com.google.android.apps.healthdata");
  });

  it("asks where the readings may go, then Health Connect, then brings in two weeks", async () => {
    hc.aggregateRecord.mockImplementation(
      async (request) =>
        (request.recordType === "Steps" ? { dataOrigins: ["fit"], COUNT_TOTAL: 4200 } : { dataOrigins: [] }) as never,
    );
    const puts: unknown[] = [];
    const posts: { days: { day: string }[] }[] = [];
    fakeApi(
      routes({
        "PUT /wearables/phone/health_connect": (body) => {
          puts.push(body);
          return { body: link() };
        },
        "POST /wearables/phone/health_connect/days": (body) => {
          posts.push(body as never);
          return {
            body: {
              saved: [row({ id: "y", steps: 9000, logged_at: "2026-12-01T12:00:00Z" }), row({ steps: 4200 })],
              last_synced_at: new Date().toISOString(),
            },
          };
        },
      }),
    );
    await renderWithProviders(<Health />);

    expect(await screen.findByText(/Step 1 of 3/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Connect Health Connect" }));
    const agree = screen.getByRole("button", { name: "Agree and connect Health Connect" });
    expect(agree.props.accessibilityState.disabled).toBe(true);

    await fireEvent(
      screen.getByLabelText("I agree that the shared AI models may receive my Health Connect readings."),
      "valueChange",
      true,
    );
    await fireEvent.press(screen.getByRole("button", { name: "Agree and connect Health Connect" }));

    expect(await screen.findByText("Saved 2 days. Today: 4,200 steps.")).toBeTruthy();
    expect(puts).toEqual([{ ai_consent: true }]);
    expect(posts[0].days).toHaveLength(FIRST_SYNC_DAYS);
    expect(posts[0].days.at(-1)).toMatchObject({ steps: 4200 });
    expect(screen.getByText("Connected")).toBeTruthy();
  });

  it("connects straight away with the member's own model", async () => {
    const puts: unknown[] = [];
    fakeApi(
      routes({
        "GET /ai/model": { body: { mode: "own", available: true } },
        "PUT /wearables/phone/health_connect": (body) => {
          puts.push(body);
          return { body: link({ ai_consent_at: null }) };
        },
        "POST /wearables/phone/health_connect/days": { body: { saved: [], last_synced_at: new Date().toISOString() } },
      }),
    );
    await renderWithProviders(<Health />);

    expect(await screen.findByText(/your own AI model and nowhere else/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Connect Health Connect" }));

    expect(await screen.findByText(/Health Connect has nothing for these days yet/)).toBeTruthy();
    expect(puts).toEqual([{ ai_consent: false }]);
  });

  it("connects nothing when Health Connect allows nothing", async () => {
    hc.requestPermission.mockResolvedValueOnce([]);
    const api = fakeApi(routes({ "GET /ai/model": { body: { mode: "own", available: true } } }));
    await renderWithProviders(<Health />);

    await fireEvent.press(await screen.findByRole("button", { name: "Connect Health Connect" }));

    expect(await screen.findByText(/didn't allow any readings/)).toBeTruthy();
    expect(api.mock.calls.some(([, init]) => (init as { method?: string })?.method === "PUT")).toBe(false);
  });

  it("stays connected when the first sync fails", async () => {
    fakeApi(
      routes({
        "GET /ai/model": { body: { mode: "own", available: true } },
        "PUT /wearables/phone/health_connect": { body: link({ ai_consent_at: null }) },
        "POST /wearables/phone/health_connect/days": new TypeError("Network request failed"),
      }),
    );
    await renderWithProviders(<Health />);

    await fireEvent.press(await screen.findByRole("button", { name: "Connect Health Connect" }));

    expect(await screen.findByText("Sync didn't finish")).toBeTruthy();
    expect(screen.getByText("Connected")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sync now" })).toBeTruthy();
  });

  it("doesn't count Health Connect's sheet as leaving Guru", async () => {
    let during: boolean | null = null;
    hc.requestPermission.mockImplementationOnce(async () => {
      during = inSystemSheet();
      return READS;
    });
    fakeApi(
      routes({
        "GET /ai/model": { body: { mode: "own", available: true } },
        "PUT /wearables/phone/health_connect": { body: link({ ai_consent_at: null }) },
        "POST /wearables/phone/health_connect/days": { body: { saved: [], last_synced_at: new Date().toISOString() } },
      }),
    );
    await renderWithProviders(<Health />);

    await fireEvent.press(await screen.findByRole("button", { name: "Connect Health Connect" }));

    await screen.findByText(/Health Connect has nothing for these days yet/);
    expect(during).toBe(true);
    expect(inSystemSheet()).toBe(false);
  });

  it("syncs, changes the AI choice and disconnects", async () => {
    const calls: string[] = [];
    fakeApi(
      routes({
        "GET /wearables/phone/health_connect": {
          body: link({ last_synced_at: new Date(Date.now() - HOUR).toISOString() }),
        },
        "POST /wearables/phone/health_connect/days": () => {
          calls.push("sync");
          return { body: { saved: [row({ sleep_hours: 7.5 })], last_synced_at: new Date().toISOString() } };
        },
        "PUT /wearables/phone/health_connect": (body) => {
          calls.push(`ai ${(body as { ai_consent: boolean }).ai_consent}`);
          return { body: link({ ai_consent_at: null, ai_uses_readings: false }) };
        },
        "DELETE /wearables/phone/health_connect": () => {
          calls.push("delete");
          return { status: 204 };
        },
      }),
    );
    await renderWithProviders(<Health />);

    expect(await screen.findByText("Last synced 1 hour ago")).toBeTruthy();
    expect(screen.getByText("Shared AI models may receive these readings")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Sync now" }));
    expect(await screen.findByText("Saved 1 day. Today: 7.5 h sleep.")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Stop sharing with AI" }));
    expect(await screen.findByText("The AI doesn't use these readings")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Disconnect" }));
    expect(alert.mock.calls.at(-1)?.[0]).toBe("Disconnect Health Connect?");
    await pressAlert("Disconnect");

    expect(await screen.findByRole("button", { name: "Connect Health Connect" })).toBeTruthy();
    expect(calls).toEqual(["sync", "ai false", "delete"]);
  });

  it("says when Health Connect no longer allows anything", async () => {
    hc.getGrantedPermissions.mockResolvedValue([]);
    fakeApi(routes({ "GET /wearables/phone/health_connect": { body: link() } }));
    await renderWithProviders(<Health />);

    expect(await screen.findByText(/doesn't let Guru read anything/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Allow readings again" }));
    expect(hc.requestPermission).toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Sync now" })).toBeTruthy();
  });

  it("opens Health Connect to change Guru's access", async () => {
    fakeApi(routes({ "GET /wearables/phone/health_connect": { body: link() } }));
    await renderWithProviders(<Health />);
    await fireEvent.press(await screen.findByRole("button", { name: "Open Health Connect" }));
    expect(hc.openHealthConnectSettings).toHaveBeenCalled();
  });

  it("sends Google Health's connection to the website", async () => {
    fakeApi(routes());
    await renderWithProviders(<Health />);

    await fireEvent.press(await screen.findByRole("button", { name: "Connect on the website" }));

    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith("https://guru-iam.vercel.app/wearables");
  });

  it("syncs a Google Health connection the website made", async () => {
    fakeApi(
      routes({
        "GET /wearables/connection": {
          body: google({
            connected: true,
            status: "active",
            readings: ["steps", "sleep_hours"],
            ai_uses_readings: false,
          }),
        },
        "POST /wearables/sync": {
          body: {
            day: "2026-12-24",
            reading: row({ steps: 800 }),
            skipped: [],
            last_synced_at: new Date().toISOString(),
          },
        },
      }),
    );
    await renderWithProviders(<Health />);

    expect(await screen.findByText("Sharing with Guru: Steps, Sleep")).toBeTruthy();
    const buttons = screen.getAllByRole("button", { name: "Sync now" });
    await fireEvent.press(buttons.at(-1)!);

    expect(await screen.findByText("Today: 800 steps.")).toBeTruthy();
  });

  it("leaves Google Health out when the server hasn't set it up", async () => {
    fakeApi(routes({ "GET /wearables/connection": { body: google({ available: false }) } }));
    await renderWithProviders(<Health />);
    expect(await screen.findByRole("button", { name: "Connect Health Connect" })).toBeTruthy();
    expect(screen.queryByText("Google Health")).toBeNull();
  });
});

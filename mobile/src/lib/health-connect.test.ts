import { Platform } from "react-native";
import * as HC from "react-native-health-connect";

import {
  askForAccess,
  dayKey,
  dayStart,
  grantedTypes,
  healthConnectStatus,
  readDays,
  sleepHours,
} from "@/lib/health-connect";

const hc = jest.mocked(HC);

afterEach(() => jest.restoreAllMocks());

describe("healthConnectStatus", () => {
  it("is unsupported off Android", async () => {
    expect(await healthConnectStatus()).toBe("unsupported");
  });

  it.each([
    [3, "ready"],
    [2, "update"],
    [1, "missing"],
  ])("reads SDK status %i as %s on Android", async (sdk, status) => {
    jest.replaceProperty(Platform, "OS", "android");
    hc.getSdkStatus.mockResolvedValueOnce(sdk);
    expect(await healthConnectStatus()).toBe(status);
  });

  it("counts a failing check as missing", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    hc.getSdkStatus.mockRejectedValueOnce(new Error("no provider"));
    expect(await healthConnectStatus()).toBe("missing");
  });
});

describe("permissions", () => {
  it("asks for the four reads and keeps only reads that were allowed", async () => {
    hc.requestPermission.mockResolvedValueOnce([
      { accessType: "read", recordType: "Steps" },
      { accessType: "write", recordType: "SleepSession" },
      { accessType: "read", recordType: "HeartRateVariabilityRmssd" },
    ]);

    expect(await askForAccess()).toEqual(["Steps", "HeartRateVariabilityRmssd"]);
    expect(hc.requestPermission.mock.calls.at(-1)?.[0]).toEqual([
      { accessType: "read", recordType: "Steps" },
      { accessType: "read", recordType: "SleepSession" },
      { accessType: "read", recordType: "RestingHeartRate" },
      { accessType: "read", recordType: "HeartRateVariabilityRmssd" },
    ]);
  });

  it("has nothing when Health Connect won't start", async () => {
    hc.initialize.mockResolvedValueOnce(false);
    expect(await grantedTypes()).toEqual([]);
  });
});

describe("sleepHours", () => {
  const start = new Date("2026-12-20T00:00:00");
  const end = new Date("2026-12-21T00:00:00");
  const at = (hours: number) => new Date(start.getTime() + hours * 3_600_000).toISOString();

  it("counts the sessions that end that day, without the time awake", () => {
    const sessions = [
      {
        startTime: at(-2), // 22:00 the evening before
        endTime: at(6),
        stages: [
          { startTime: at(-2), endTime: at(3), stage: 4 }, // light, 5 h
          { startTime: at(3), endTime: at(3.5), stage: 1 }, // awake
          { startTime: at(3.5), endTime: at(6), stage: 6 }, // REM, 2.5 h
        ],
      },
      { startTime: at(14), endTime: at(14.75) }, // a nap without stages
      { startTime: at(22), endTime: at(30) }, // ends tomorrow: not this day
    ];
    expect(sleepHours(sessions, start, end)).toBe(8.25);
  });

  it("is null without a session that ends that day", () => {
    expect(sleepHours([{ startTime: at(22), endTime: at(30) }], start, end)).toBeNull();
  });
});

describe("readDays", () => {
  it("reads each day from midnight, oldest first, with what was allowed", async () => {
    const now = new Date(2026, 11, 24, 15, 30);
    hc.aggregateRecord.mockImplementation(async (request) => {
      const day = new Date(request.timeRangeFilter.operator === "between" ? request.timeRangeFilter.startTime : 0);
      const today = day.getDate() === 24;
      if (request.recordType === "Steps") return { dataOrigins: ["fit"], COUNT_TOTAL: today ? 5300 : 9100 } as never;
      return { dataOrigins: today ? [] : ["watch"], BPM_AVG: 58.6, BPM_MIN: 50, BPM_MAX: 70 } as never;
    });
    hc.readRecords.mockImplementation(async (type) => {
      if (type === "HeartRateVariabilityRmssd")
        return { records: [{ heartRateVariabilityMillis: 40 }, { heartRateVariabilityMillis: 45 }] } as never;
      return {
        records: [{ startTime: "2026-12-23T23:00:00", endTime: "2026-12-24T06:30:00" }],
      } as never;
    });

    const days = await readDays(["Steps", "RestingHeartRate", "HeartRateVariabilityRmssd", "SleepSession"], 2, now);

    expect(days).toEqual([
      { day: "2026-12-23", steps: 9100, heart_rate: 59, hrv: 43 },
      { day: "2026-12-24", steps: 5300, hrv: 43, sleep_hours: 7.5 },
    ]);
    const firstRange = hc.aggregateRecord.mock.calls[0][0].timeRangeFilter;
    expect(firstRange).toEqual({
      operator: "between",
      startTime: new Date(2026, 11, 23).toISOString(),
      endTime: new Date(2026, 11, 24).toISOString(),
    });
    // Today ends now, not at midnight.
    const lastRange = hc.aggregateRecord.mock.calls.at(-1)?.[0].timeRangeFilter;
    expect(lastRange).toMatchObject({ endTime: now.toISOString() });
  });

  it("asks only for what was allowed, and a failing read leaves the others", async () => {
    hc.aggregateRecord.mockReset();
    hc.readRecords.mockReset();
    hc.aggregateRecord.mockResolvedValue({ dataOrigins: ["fit"], COUNT_TOTAL: 10 } as never);
    hc.readRecords.mockRejectedValue(new Error("SecurityException"));

    const [day] = await readDays(["Steps", "SleepSession"], 1, new Date(2026, 11, 24, 9));

    expect(day).toEqual({ day: "2026-12-24", steps: 10 });
    expect(hc.aggregateRecord.mock.calls.map(([r]) => r.recordType)).toEqual(["Steps"]);
  });
});

describe("days", () => {
  it("names the local day and steps back across months", () => {
    const now = new Date(2027, 0, 2, 1, 0);
    expect(dayKey(now)).toBe("2027-01-02");
    expect(dayKey(dayStart(now, 3))).toBe("2026-12-30");
  });
});

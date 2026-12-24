// Health Connect on Android (MOBILE_PLAN.md §6 B4, #249): whether the phone
// has it, the read permissions, and one summary per local day, in the shape
// /wearables/phone/health_connect/days takes. HealthKit joins in M13.
//
// A day's readings follow the Google Health sync on the server: steps and
// resting heart rate for the day, HRV as the day's average, and sleep from the
// sessions that end that day (last night counts for today).
import { Platform } from "react-native";
import {
  aggregateRecord,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  openHealthConnectSettings,
  readRecords,
  requestPermission,
  SdkAvailabilityStatus,
} from "react-native-health-connect";

import type { PhoneDay } from "@guru/shared/api/wearablesService";

import { withSystemSheet } from "@/lib/app-lock";

/** What Guru reads, with the reading each one fills. */
export const READ_TYPES = {
  Steps: "steps",
  SleepSession: "sleep_hours",
  RestingHeartRate: "heart_rate",
  HeartRateVariabilityRmssd: "hrv",
} as const;

export type ReadType = keyof typeof READ_TYPES;
export type Reading = (typeof READ_TYPES)[ReadType];

const ALL_TYPES = Object.keys(READ_TYPES) as ReadType[];

/** "unsupported": not Android. "missing": not installed. "update": too old. */
export type HealthConnectStatus = "unsupported" | "missing" | "update" | "ready";

/** Health Connect's page on Google Play, to install or update it. */
export const HEALTH_CONNECT_STORE_URL = "market://details?id=com.google.android.apps.healthdata";

export async function healthConnectStatus(): Promise<HealthConnectStatus> {
  if (Platform.OS !== "android") return "unsupported";
  try {
    const status = await getSdkStatus();
    if (status === SdkAvailabilityStatus.SDK_AVAILABLE) return "ready";
    if (status === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return "update";
    return "missing";
  } catch {
    return "missing";
  }
}

const onlyReads = (granted: { accessType: string; recordType?: string }[]): ReadType[] =>
  ALL_TYPES.filter((type) => granted.some((p) => p.accessType === "read" && p.recordType === type));

/** The read permissions the member has given Guru in Health Connect. */
export async function grantedTypes(): Promise<ReadType[]> {
  if (!(await initialize())) return [];
  return onlyReads((await getGrantedPermissions()) as { accessType: string; recordType?: string }[]);
}

/** Opens Health Connect's own sheet; resolves to what the member allowed. */
export async function askForAccess(): Promise<ReadType[]> {
  if (!(await initialize())) return [];
  // Its sheet sends Guru to the background; the app lock doesn't count that as leaving.
  const granted = await withSystemSheet(() =>
    requestPermission(ALL_TYPES.map((recordType) => ({ accessType: "read", recordType }))),
  );
  return onlyReads(granted as { accessType: string; recordType?: string }[]);
}

/** Where the member changes or removes Guru's access. */
export const openHealthConnect = () => openHealthConnectSettings();

// --- Days -------------------------------------------------------------------

// Sleep sessions that end in a day can start the evening before.
const SLEEP_LOOKBACK_MS = 18 * 60 * 60 * 1000;
// Stages that aren't sleep: awake, out of bed, awake in bed (7 on newer versions).
const AWAKE_STAGES = new Set([1, 3, 7]);

/** The phone's local day as YYYY-MM-DD. */
export function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local midnight of `date`'s day, `back` days earlier. */
export function dayStart(date: Date, back = 0): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - back);
}

type Interval = { startTime: string; endTime: string };
type SleepSession = Interval & { stages?: (Interval & { stage: number })[] };

const span = (i: Interval) => Math.max(0, Date.parse(i.endTime) - Date.parse(i.startTime));

/** Hours asleep in the sessions that end between `start` and `end`. */
export function sleepHours(sessions: SleepSession[], start: Date, end: Date): number | null {
  let asleep = 0;
  let found = false;
  for (const session of sessions) {
    const ends = Date.parse(session.endTime);
    if (ends < start.getTime() || ends >= end.getTime()) continue;
    found = true;
    const stages = session.stages ?? [];
    asleep += stages.length
      ? stages.filter((s) => !AWAKE_STAGES.has(s.stage)).reduce((sum, s) => sum + span(s), 0)
      : span(session);
  }
  if (!found) return null;
  return Math.min(24, Math.round((asleep / 3_600_000) * 100) / 100);
}

const between = (start: Date, end: Date) => ({
  operator: "between" as const,
  startTime: start.toISOString(),
  endTime: end.toISOString(),
});

async function readDay(types: ReadType[], start: Date, end: Date): Promise<PhoneDay> {
  const day: PhoneDay = { day: dayKey(start) };
  const range = between(start, end);
  // One failing reading (a permission just removed, say) leaves the others.
  const attempt = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch {
      // Left out of this day.
    }
  };
  await Promise.all([
    types.includes("Steps") &&
      attempt(async () => {
        const result = await aggregateRecord({ recordType: "Steps", timeRangeFilter: range });
        if (result.dataOrigins.length) day.steps = Math.min(200_000, Math.round(result.COUNT_TOTAL));
      }),
    types.includes("RestingHeartRate") &&
      attempt(async () => {
        const result = await aggregateRecord({ recordType: "RestingHeartRate", timeRangeFilter: range });
        if (result.dataOrigins.length && result.BPM_AVG >= 20)
          day.heart_rate = Math.min(250, Math.round(result.BPM_AVG));
      }),
    types.includes("HeartRateVariabilityRmssd") &&
      attempt(async () => {
        const { records } = await readRecords("HeartRateVariabilityRmssd", { timeRangeFilter: range });
        if (records.length) {
          const mean = records.reduce((sum, r) => sum + r.heartRateVariabilityMillis, 0) / records.length;
          day.hrv = Math.min(500, Math.round(mean));
        }
      }),
    types.includes("SleepSession") &&
      attempt(async () => {
        const from = new Date(start.getTime() - SLEEP_LOOKBACK_MS);
        const { records } = await readRecords("SleepSession", { timeRangeFilter: between(from, end) });
        const hours = sleepHours(records as SleepSession[], start, end);
        if (hours !== null) day.sleep_hours = hours;
      }),
  ]);
  return day;
}

/** Summaries for today and the `count - 1` days before it, oldest first. */
export async function readDays(types: ReadType[], count: number, now = new Date()): Promise<PhoneDay[]> {
  const days: PhoneDay[] = [];
  for (let back = count - 1; back >= 0; back--) {
    const start = dayStart(now, back);
    // The next local midnight (a day can be 23 or 25 hours), or now for today.
    const end = back === 0 ? now : dayStart(now, back - 1);
    days.push(await readDay(types, start, end));
  }
  return days;
}

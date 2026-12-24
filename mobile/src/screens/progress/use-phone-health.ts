// The phone's health sync (#249): the server link, the device's state, and a
// sync that reads Health Connect and saves the days. The app syncs on its own
// when it opens or comes back to the front, at most every few hours.
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState, Platform } from "react-native";

import { ApiError } from "@guru/shared/api/client";
import { getPhoneHealth, savePhoneDays, type PhoneSync } from "@guru/shared/api/wearablesService";

import { grantedTypes, healthConnectStatus, readDays, type ReadType } from "@/lib/health-connect";

export const PHONE_HEALTH_KEY = ["phone-health", "health_connect"] as const;
/** What this phone allows: Health Connect's state and Guru's read permissions. */
export const HEALTH_DEVICE_KEY = ["health-connect", "device"] as const;

const DAY_MS = 24 * 60 * 60 * 1000;
export const AUTO_SYNC_EVERY = 3 * 60 * 60 * 1000;
/** The first sync brings in two weeks; later ones the days since, plus two. */
export const FIRST_SYNC_DAYS = 14;
const MIN_SYNC_DAYS = 3; // steps and sleep can still arrive a day or two late

export function daysToRead(lastSynced: string | null, now = Date.now()): number {
  if (!lastSynced) return FIRST_SYNC_DAYS;
  const since = Math.ceil(Math.max(0, now - Date.parse(lastSynced)) / DAY_MS);
  return Math.min(FIRST_SYNC_DAYS, Math.max(MIN_SYNC_DAYS, since + 2));
}

export const usePhoneHealth = () =>
  useQuery({ queryKey: PHONE_HEALTH_KEY, queryFn: () => getPhoneHealth("health_connect") });

export const useHealthDevice = () =>
  useQuery({
    queryKey: HEALTH_DEVICE_KEY,
    queryFn: async () => {
      const status = await healthConnectStatus();
      const types = status === "ready" ? await grantedTypes().catch(() => [] as ReadType[]) : [];
      return { status, types };
    },
    // The member may have just changed it in Health Connect.
    staleTime: 0,
  });

/** Reads the days due and saves them; the link's sync time follows. */
export async function syncHealthConnect(
  queryClient: QueryClient,
  types: ReadType[],
  lastSynced: string | null,
): Promise<PhoneSync> {
  const days = await readDays(types, daysToRead(lastSynced));
  try {
    const result = await savePhoneDays("health_connect", days);
    queryClient.setQueryData(PHONE_HEALTH_KEY, (old: Awaited<ReturnType<typeof getPhoneHealth>> | undefined) =>
      old ? { ...old, last_synced_at: result.last_synced_at } : old,
    );
    void queryClient.invalidateQueries({ queryKey: ["biometric-logs"] });
    return result;
  } catch (error) {
    // Disconnected elsewhere (another phone, the website, starting over).
    if (error instanceof ApiError && error.status === 404) {
      void queryClient.invalidateQueries({ queryKey: PHONE_HEALTH_KEY });
    }
    throw error;
  }
}

/** Syncs when the member is connected, allows something and the last sync is old. */
export async function syncIfDue(queryClient: QueryClient, now = Date.now()): Promise<PhoneSync | null> {
  if (Platform.OS !== "android") return null;
  const link = await queryClient.fetchQuery({
    queryKey: PHONE_HEALTH_KEY,
    queryFn: () => getPhoneHealth("health_connect"),
    staleTime: 30 * 60 * 1000,
  });
  if (!link.connected) return null;
  if (link.last_synced_at && now - Date.parse(link.last_synced_at) < AUTO_SYNC_EVERY) return null;
  if ((await healthConnectStatus()) !== "ready") return null;
  const types = await grantedTypes();
  if (!types.length) return null;
  return syncHealthConnect(queryClient, types, link.last_synced_at);
}

/** Used once, in the tabs layout: syncs on opening and on coming back. */
export function useHealthAutoSync() {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (Platform.OS !== "android") return;
    let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        await syncIfDue(queryClient);
      } catch {
        // Quietly: the Health screen shows the state and a Sync button.
      } finally {
        running = false;
      }
    };
    void run();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void run();
    });
    return () => subscription.remove();
  }, [queryClient]);
}

// Biometric readings of the signed-in user. Rows keep the table's column
// names, as the Supabase queries returned them.
import { apiClient } from "@/services/apiClient";

export interface BiometricLog {
  id: string;
  user_id: string;
  heart_rate: number | null;
  sleep_hours: number | null;
  steps: number | null;
  stress_level: number | null;
  hrv: number | null;
  blood_oxygen: number | null;
  source: string | null;
  notes: string | null;
  logged_at: string | null;
  created_at: string;
}

export type BiometricReading = {
  heart_rate?: number | null;
  sleep_hours?: number | null;
  steps?: number | null;
  stress_level?: number | null;
  hrv?: number | null;
  blood_oxygen?: number | null;
  notes?: string | null;
  logged_at?: string;
};

/** Most recent first unless `order` is "asc", by `logged_at`. `since` and `until` are inclusive ISO times. */
export const listBiometricLogs = (
  options: { since?: string; until?: string; order?: "asc" | "desc"; limit?: number } = {},
): Promise<BiometricLog[]> => apiClient.get<BiometricLog[]>("/biometric-logs", { params: options });

/** Saves a reading the user typed in (`source` is "manual"). */
export const createBiometricLog = (reading: BiometricReading): Promise<BiometricLog> =>
  apiClient.post<BiometricLog>("/biometric-logs", reading);

// --- Google Health connection (#10; MIGRATION_PLAN.md §8a) ---------------

/** Readings a sync can write; which ones depends on what the user allowed on Google's screen. */
export type HealthReading = "heart_rate" | "hrv" | "blood_oxygen" | "steps" | "sleep_hours";

export interface HealthConnection {
  /** False until the server has a Google OAuth client set up. */
  available: boolean;
  connected: boolean;
  status: "active" | "needs_reconnect" | null;
  granted_scopes: string[];
  readings: HealthReading[];
  connected_at: string | null;
  last_synced_at: string | null;
}

export interface HealthSync {
  /** The user's local day the sync covered (YYYY-MM-DD). */
  day: string;
  /** The day's row, or null when Google had nothing for that day. */
  reading: BiometricLog | null;
  skipped: HealthReading[];
  last_synced_at: string;
}

export const getHealthConnection = (): Promise<HealthConnection> =>
  apiClient.get<HealthConnection>("/wearables/connection");

/** Google's consent page for this user; the browser goes there next. */
export const startGoogleHealthConnect = async (): Promise<string> =>
  (await apiClient.post<{ url: string }>("/wearables/google/authorize")).url;

/** Finishes the connection with the `code` and `state` Google sent back to /wearables. */
export const finishGoogleHealthConnect = (code: string, state: string): Promise<HealthConnection> =>
  apiClient.post<HealthConnection>("/wearables/google/callback", { code, state });

export const syncGoogleHealth = (): Promise<HealthSync> => apiClient.post<HealthSync>("/wearables/sync");

/** Unlinks Google Health; readings already synced stay. */
export const disconnectGoogleHealth = (): Promise<void> =>
  apiClient.delete<void>("/wearables/connection");

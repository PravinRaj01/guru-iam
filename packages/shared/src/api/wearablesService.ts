// Biometric readings of the signed-in user. Rows keep the table's column
// names, as the old queries returned them.
import { apiClient } from "./client";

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
  /** When the user agreed that the shared AI models may receive the readings (#106). */
  ai_consent_at: string | null;
  /** Whether the AI uses the readings now: after that agreement, or through the user's own model. */
  ai_uses_readings: boolean;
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

/**
 * Google's consent page for this user; the browser goes there next. Without
 * `aiConsent` the server connects only users on their own AI model (#106).
 */
export const startGoogleHealthConnect = async (aiConsent: boolean): Promise<string> =>
  (await apiClient.post<{ url: string }>("/wearables/google/authorize", { ai_consent: aiConsent })).url;

/** Lets the shared AI models receive the readings, or stops it. */
export const setHealthAiConsent = (consent: boolean): Promise<HealthConnection> =>
  apiClient.put<HealthConnection>("/wearables/connection/ai-consent", { consent });

/** Finishes the connection with the `code` and `state` Google sent back to /wearables. */
export const finishGoogleHealthConnect = (code: string, state: string): Promise<HealthConnection> =>
  apiClient.post<HealthConnection>("/wearables/google/callback", { code, state });

export const syncGoogleHealth = (): Promise<HealthSync> => apiClient.post<HealthSync>("/wearables/sync");

/** Unlinks Google Health; readings already synced stay. */
export const disconnectGoogleHealth = (): Promise<void> => apiClient.delete<void>("/wearables/connection");

// --- Health Connect and HealthKit, from the app (#249) --------------------

/** The phone's health app; also the `source` of the readings it sends. */
export type PhonePlatform = "health_connect" | "healthkit";

export interface PhoneHealthLink {
  connected: boolean;
  connected_at: string | null;
  last_synced_at: string | null;
  /** When the member agreed that the shared AI models may receive these readings (#106). */
  ai_consent_at: string | null;
  /** Whether the AI uses them now: after that agreement, or through the member's own model. */
  ai_uses_readings: boolean;
}

/** One day's summary as the phone read it; `day` is the local day (YYYY-MM-DD). */
export interface PhoneDay {
  day: string;
  heart_rate?: number | null;
  hrv?: number | null;
  steps?: number | null;
  sleep_hours?: number | null;
}

export interface PhoneSync {
  /** One row per day that had readings, oldest first. */
  saved: BiometricLog[];
  last_synced_at: string;
}

export const getPhoneHealth = (platform: PhonePlatform): Promise<PhoneHealthLink> =>
  apiClient.get<PhoneHealthLink>(`/wearables/phone/${platform}`);

/**
 * Connects the phone's health app, or changes the AI choice of a link that
 * exists. A new link needs `aiConsent` unless the member uses their own model.
 */
export const connectPhoneHealth = (platform: PhonePlatform, aiConsent: boolean): Promise<PhoneHealthLink> =>
  apiClient.put<PhoneHealthLink>(`/wearables/phone/${platform}`, { ai_consent: aiConsent });

/** Saves up to 14 day summaries; a day sent again updates its row. */
export const savePhoneDays = (platform: PhonePlatform, days: PhoneDay[]): Promise<PhoneSync> =>
  apiClient.post<PhoneSync>(`/wearables/phone/${platform}/days`, { days });

/** Stops the sync on the server; readings already saved stay. */
export const disconnectPhoneHealth = (platform: PhonePlatform): Promise<void> =>
  apiClient.delete<void>(`/wearables/phone/${platform}`);

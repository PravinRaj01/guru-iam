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

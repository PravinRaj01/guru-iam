// Check-ins, relapses and coping activities of the signed-in user. Rows keep
// the table's column names, as the Supabase queries returned them.
import { apiClient } from "@/services/apiClient";

type Order = "asc" | "desc";

export interface CheckIn {
  id: string;
  user_id: string;
  mood: string;
  urge_intensity: number | null;
  notes: string | null;
  created_at: string;
}

export interface Relapse {
  id: string;
  user_id: string;
  relapse_date: string;
  notes: string | null;
  triggers: string[] | null;
  created_at: string;
}

export interface CopingActivity {
  id: string;
  user_id: string;
  activity_name: string;
  category: string;
  helpful: boolean | null;
  times_used: number | null;
  created_at: string;
}

/** Newest first unless `order` is "asc". `since` and `until` are inclusive ISO times. */
export const listCheckIns = (
  options: { since?: string; until?: string; order?: Order; limit?: number } = {},
): Promise<CheckIn[]> => apiClient.get<CheckIn[]>("/check-ins", { params: options });

export const createCheckIn = (checkIn: {
  mood: string;
  urge_intensity?: number | null;
  notes?: string | null;
}): Promise<CheckIn> => apiClient.post<CheckIn>("/check-ins", checkIn);

/** Most recent first unless `order` is "asc". */
export const listRelapses = (
  options: { order?: Order; limit?: number } = {},
): Promise<Relapse[]> => apiClient.get<Relapse[]>("/relapses", { params: options });

/** `relapse_date` defaults to now on the server. */
export const createRelapse = (
  relapse: { relapse_date?: string; notes?: string | null; triggers?: string[] | null } = {},
): Promise<Relapse> => apiClient.post<Relapse>("/relapses", relapse);

/** Most used first. */
export const listCopingActivities = (options: { limit?: number } = {}): Promise<CopingActivity[]> =>
  apiClient.get<CopingActivity[]>("/coping-activities", { params: options });

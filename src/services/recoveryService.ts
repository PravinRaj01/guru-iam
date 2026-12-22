// Check-ins, relapses and coping activities of the signed-in user. Rows keep
// the table's column names, as the old queries returned them.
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

/** A new check-in and what it earned; the server works out XP and streaks (#35). */
export interface CheckInCreated extends CheckIn {
  xp_awarded: number;
  streak_bonus: number;
  current_streak: number;
  longest_streak: number;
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
}): Promise<CheckInCreated> => apiClient.post<CheckInCreated>("/check-ins", checkIn);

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

export type CopingTool = "breathing" | "meditation" | "strategy";

export interface CopingUse {
  id: string;
  tool: CopingTool;
  /** Which meditation or strategy, where there's a choice. */
  name: string | null;
  created_at: string;
}

/** A finished breathing exercise, meditation or strategy (#148). */
export const recordCopingUse = (use: { tool: CopingTool; name?: string | null }): Promise<CopingUse> =>
  apiClient.post<CopingUse>("/coping-uses", use);

/** Newest first. `since` is an inclusive ISO time: local midnight for today's uses. */
export const listCopingUses = (options: { since?: string; limit?: number } = {}): Promise<CopingUse[]> =>
  apiClient.get<CopingUse[]>("/coping-uses", { params: options });

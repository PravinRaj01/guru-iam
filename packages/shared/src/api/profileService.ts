// The signed-in user's profile, from /profiles/me. Field names are the
// `profiles` columns, as the old queries returned them.
import { apiClient, clearSession } from "./client";

export interface Profile {
  id: string;
  pseudonym: string | null;
  sobriety_start_date: string;
  created_at: string;
  updated_at: string;
  privacy_settings: Record<string, unknown> | null;
  addiction_type: string | null;
  background_image_url: string | null;
  onboarding_completed: boolean | null;
  xp: number | null;
  level: number | null;
  /** The last level a client showed the level-up moment for (#244). */
  level_celebrated: number;
  points: number | null;
  current_streak: number | null;
  longest_streak: number | null;
  last_check_in: string | null;
  notification_preferences: Record<string, unknown> | null;
  preferred_language: string | null;
}

/** What `privacy_settings` holds; every key is optional. */
export interface PrivacySettings {
  share_journal?: boolean;
  share_check_ins?: boolean;
  share_milestones?: boolean;
}

/** What `notification_preferences` holds; every key is optional. */
export interface NotificationPreferences {
  daily_reminder?: boolean;
  daily_reminder_time?: string;
  timezone?: string;
  weekly_report?: boolean;
  weekly_report_day?: string;
  weekly_report_time?: string;
  milestone_alerts?: boolean;
  /** Comments and loves on your posts (#292); on unless turned off. */
  community_updates?: boolean;
  supporter_updates?: boolean;
  proactive_enabled?: boolean;
  proactive_frequency?: string;
  quiet_hours_enabled?: boolean;
  quiet_hours_start?: string;
  quiet_hours_end?: string;
  chat_head_enabled?: boolean;
  discreet_notifications?: boolean;
}

// XP, streaks and last_check_in are earned through POST /check-ins only (#35),
// and the server raises the level with the XP (#244).
export type ProfileUpdate = Partial<
  Omit<
    Profile,
    | "id"
    | "created_at"
    | "updated_at"
    | "xp"
    | "level"
    | "level_celebrated"
    | "current_streak"
    | "longest_streak"
    | "last_check_in"
  >
>;

export const getMyProfile = (): Promise<Profile> => apiClient.get<Profile>("/profiles/me");

/** Changes only the fields given; returns the updated profile. */
export const updateMyProfile = (changes: ProfileUpdate): Promise<Profile> =>
  apiClient.patch<Profile>("/profiles/me", changes);

/** The answer to claiming the level-up moment. */
export interface LevelUp {
  /** True only for the first client to ask after a new level. */
  celebrate: boolean;
  from_level: number;
  to_level: number;
}

/**
 * Claims the level-up moment for the newest level (#244). When the web and
 * the app ask at once, only one gets `celebrate: true`, so it shows once.
 */
export const claimLevelUp = (): Promise<LevelUp> => apiClient.post<LevelUp>("/profiles/me/level-up");

/** Deletes everything the user recorded and sends them back to onboarding. */
export const resetMyData = (): Promise<Profile> => apiClient.post<Profile>("/profiles/me/reset");

/** Deletes the account and all its data, then signs out locally. */
export const deleteMyAccount = async (): Promise<void> => {
  await apiClient.delete("/auth/me");
  clearSession();
};

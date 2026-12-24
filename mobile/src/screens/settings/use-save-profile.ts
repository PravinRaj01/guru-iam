// One section's save, as on the web (#130). Several sections keep their
// settings in the same `notification_preferences` object, and the server
// replaces it whole, so a section sends its own keys on top of what was last
// saved: it never overwrites another section's settings with stale values.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ApiError } from "@guru/shared/api/client";
import {
  getMyProfile,
  updateMyProfile,
  type NotificationPreferences,
  type Profile,
  type ProfileUpdate,
} from "@guru/shared/api/profileService";
import type { TranslationKey } from "@guru/shared/i18n";

import { isNetworkError } from "@/lib/problem";
import { PROFILE_KEY } from "@/providers/auth-provider";

export interface SaveInput {
  changes?: ProfileUpdate;
  prefs?: NotificationPreferences;
}

export const useProfile = () => useQuery({ queryKey: PROFILE_KEY, queryFn: getMyProfile });

export function useSaveProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ changes, prefs }: SaveInput) => {
      const body: ProfileUpdate = { ...changes };
      if (prefs) {
        const current = queryClient.getQueryData<Profile>(PROFILE_KEY) ?? (await getMyProfile());
        const saved = (current.notification_preferences ?? {}) as NotificationPreferences;
        body.notification_preferences = { ...saved, ...prefs };
      }
      return updateMyProfile(body);
    },
    // Today, Progress and the share sheet read this same key.
    onSuccess: (profile) => queryClient.setQueryData(PROFILE_KEY, profile),
  });
}

/** The saved preferences, typed. */
export const prefsOf = (profile: Profile) => (profile.notification_preferences ?? {}) as NotificationPreferences;

/** What to say when a save fails: the server's reason, or that it needs a connection. */
export function saveProblem(error: unknown, t: (key: TranslationKey) => string): string {
  if (error instanceof ApiError) return error.message || t("settings.saveFailed");
  return t(isNetworkError(error) ? "mobile.needsConnection" : "settings.saveFailed");
}

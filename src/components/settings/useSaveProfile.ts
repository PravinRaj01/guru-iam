// One section's save (#130). Several sections keep their settings in the same
// `notification_preferences` object, and the server replaces that object
// whole, so a section sends its own keys on top of what was last saved: it
// never overwrites another section's settings with stale values.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@guru/shared/logic/errors";
import {
  getMyProfile,
  updateMyProfile,
  type NotificationPreferences,
  type Profile,
  type ProfileUpdate,
} from "@guru/shared/api/profileService";

export const profileKey = (userId: string | undefined) => ["profile", userId] as const;

interface SaveInput {
  changes?: ProfileUpdate;
  prefs?: NotificationPreferences;
  /** The toast after a save, such as "Reminders saved". */
  done: string;
}

export function useSaveProfile() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const key = profileKey(user?.id);

  return useMutation({
    mutationFn: async ({ changes, prefs }: SaveInput) => {
      const body: ProfileUpdate = { ...changes };
      if (prefs) {
        const current = queryClient.getQueryData<Profile | null>(key) ?? (await getMyProfile());
        const saved = (current?.notification_preferences ?? {}) as NotificationPreferences;
        body.notification_preferences = { ...saved, ...prefs };
      }
      return updateMyProfile(body);
    },
    onSuccess: (profile, { done }) => {
      // Dashboard, Journal and the other pages read this same key; the chat
      // head keeps its own copy to know whether to show.
      queryClient.setQueryData(key, profile);
      queryClient.invalidateQueries({ queryKey: ["profile-chat-head"] });
      toast({ title: done });
    },
    onError: (error) => {
      toast({ title: t("settings.saveFailed"), description: errorMessage(error), variant: "destructive" });
    },
  });
}

// The level-up moment (MOBILE_PLAN.md §7). The server raises the level with
// the XP (#244), wherever it was earned: a check-in, a goal, a journal entry,
// the coach. This hook claims the moment for a level not yet celebrated and
// opens the full-screen moment when the server says this client is the one
// to show it, so the web and the app never both do.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef } from "react";

import { claimLevelUp, getMyProfile } from "@guru/shared/api/profileService";

import { PROFILE_KEY } from "@/providers/auth-provider";

export function useLevelUp() {
  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: PROFILE_KEY, queryFn: getMyProfile });
  // The level last asked about, so one level is claimed once.
  const claimed = useRef<number | null>(null);
  const level = profile.data?.level ?? 1;
  const celebrated = profile.data?.level_celebrated;

  useEffect(() => {
    if (celebrated == null || level <= celebrated || claimed.current === level) return;
    claimed.current = level;
    claimLevelUp().then(
      (answer) => {
        if (!answer.celebrate) return;
        void queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
        router.push({
          pathname: "/level-up",
          params: { from: String(answer.from_level), to: String(answer.to_level) },
        });
      },
      () => {
        claimed.current = null; // try again with the next look at the profile
      },
    );
  }, [level, celebrated, queryClient]);
}

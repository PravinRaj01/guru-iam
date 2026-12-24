// The level-up moment (MOBILE_PLAN.md §7), the web's useLevelUp: when the
// member's XP has passed their level, save the new level and open the
// full-screen moment once. Levels follow the XP (shared levelForXp), so it
// fires wherever XP was earned: a check-in, a goal, a journal entry.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef } from "react";

import { getMyProfile, updateMyProfile } from "@guru/shared/api/profileService";
import { levelForXp } from "@guru/shared/logic/achievements";

import { PROFILE_KEY } from "@/providers/auth-provider";

export function useLevelUp() {
  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: PROFILE_KEY, queryFn: getMyProfile });
  // The XP last looked at, so one level is celebrated once.
  const checked = useRef<number | null>(null);
  // Only a profile read in this session: one saved on the phone may be from
  // before a level the website already celebrated.
  const fresh = profile.isFetchedAfterMount;
  const xp = profile.data?.xp;
  const level = profile.data?.level;

  useEffect(() => {
    if (!fresh || xp == null || level == null || checked.current === xp) return;
    checked.current = xp;
    const reached = levelForXp(xp);
    if (reached <= level) return;
    updateMyProfile({ level: reached }).then(
      (saved) => {
        queryClient.setQueryData(PROFILE_KEY, saved);
        router.push({ pathname: "/level-up", params: { from: String(level), to: String(reached) } });
      },
      () => {
        checked.current = null; // try again with the next look at the profile
      },
    );
  }, [fresh, xp, level, queryClient]);
}

// The level-up moment. The server raises the level with the XP (#244); this
// hook only claims the moment for a level the member hasn't seen yet. When the
// web and the app ask at once, the server answers `celebrate: true` to one of
// them, so the moment shows once.
import { useState, useEffect, useRef } from "react";
import { claimLevelUp } from "@guru/shared/api/profileService";
import { useQueryClient } from "@tanstack/react-query";

interface Profile {
  level: number | null;
  level_celebrated: number;
}

export const useLevelUp = (profile: Profile | null | undefined) => {
  const [showLevelUp, setShowLevelUp] = useState(false);
  const [oldLevel, setOldLevel] = useState(1);
  const [newLevel, setNewLevel] = useState(1);
  const queryClient = useQueryClient();
  // The level last asked about, so one level is claimed once per page.
  const claimed = useRef<number | null>(null);

  const level = profile?.level ?? 1;
  const celebrated = profile?.level_celebrated;

  useEffect(() => {
    if (celebrated == null || level <= celebrated || claimed.current === level) return;
    claimed.current = level;
    claimLevelUp().then(
      (answer) => {
        if (!answer.celebrate) return;
        setOldLevel(answer.from_level);
        setNewLevel(answer.to_level);
        setShowLevelUp(true);
        queryClient.invalidateQueries({ queryKey: ["profile"] });
        queryClient.invalidateQueries({ queryKey: ["profile-level"] });
      },
      () => {
        claimed.current = null; // try again with the next look at the profile
      },
    );
  }, [level, celebrated, queryClient]);

  const closeLevelUp = () => {
    setShowLevelUp(false);
  };

  return {
    showLevelUp,
    oldLevel,
    newLevel,
    closeLevelUp,
  };
};

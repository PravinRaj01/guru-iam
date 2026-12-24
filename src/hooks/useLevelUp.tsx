import { useState, useEffect, useRef } from "react";
import { auth } from "@guru/shared/api/authService";
import { updateMyProfile } from "@guru/shared/api/profileService";
import { useQueryClient } from "@tanstack/react-query";
import { levelForXp } from "@guru/shared/logic/achievements";

interface Profile {
  xp: number;
  level: number;
}

export const useLevelUp = (profile: Profile | null | undefined) => {
  const [showLevelUp, setShowLevelUp] = useState(false);
  const [oldLevel, setOldLevel] = useState(1);
  const [newLevel, setNewLevel] = useState(1);
  const queryClient = useQueryClient();
  const lastCheckedXP = useRef<number | null>(null);

  useEffect(() => {
    const checkAndLevelUp = async () => {
      if (!profile) return;

      const { xp, level } = profile;
      
      // Avoid re-checking the same XP value
      if (lastCheckedXP.current === xp) return;
      lastCheckedXP.current = xp;

      // Calculate what level the user should be based on total XP
      const calculatedLevel = levelForXp(xp);

      if (calculatedLevel > level) {
        // Update the profile in the database
        const { data: { user } } = await auth.getUser();
        if (!user) return;

        const saved = await updateMyProfile({ level: calculatedLevel }).then(
          () => true,
          () => false,
        );

        if (saved) {
          setOldLevel(level);
          setNewLevel(calculatedLevel);
          setShowLevelUp(true);
          
          // Invalidate queries to refresh the data
          queryClient.invalidateQueries({ queryKey: ["profile"] });
          queryClient.invalidateQueries({ queryKey: ["profile-level"] });
        }
      }
    };

    checkAndLevelUp();
  }, [profile, queryClient]);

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

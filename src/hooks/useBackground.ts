import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { getMyProfile } from "@guru/shared/api/profileService";
import { backgroundSrc } from "@/lib/backgrounds";

/**
 * Its own key under ["profile", id] so invalidating the profile refreshes it, but
 * not the Dashboard's key: that query's function also sends new members to
 * onboarding, which must not run from every page.
 */
export const backgroundKey = (userId: string | undefined) => ["profile", userId, "background"];

/** The chosen built-in background's src, or null for the plain page colour. */
export function useBackground(): string | null {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: backgroundKey(user?.id),
    queryFn: async () => (await getMyProfile())?.background_image_url ?? null,
    enabled: !!user,
    staleTime: 5 * 60 * 1000,
  });
  return backgroundSrc(data);
}

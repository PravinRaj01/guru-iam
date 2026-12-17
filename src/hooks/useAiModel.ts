// Which models answer the user's AI: the shared ones, or their own endpoint
// (AI_PLAN.md §6a). Read by Settings and by the voice buttons, which say where a
// recording goes.
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import type { TranslationKey } from "@/i18n";
import { getAiModel } from "@/services/aiService";

/** Keyed by user, so a second account on the device never sees the first one's setting. */
export const aiModelKey = (userId: string | undefined) => ["ai-model", userId] as const;

export const useAiModel = () => {
  const { user } = useAuth();
  return useQuery({
    queryKey: aiModelKey(user?.id),
    queryFn: getAiModel,
    enabled: !!user,
    staleTime: 5 * 60_000,
  });
};

export interface VoiceDestination {
  /** True when voice notes can't be sent anywhere: own model without transcription. */
  blocked: boolean;
  notice: TranslationKey;
}

/** Where a voice note goes, said next to the mic button (AI_PLAN.md §9a). */
export const useVoiceDestination = (): VoiceDestination => {
  const { data } = useAiModel();
  if (data?.mode === "own") {
    return data.transcribe_model
      ? { blocked: false, notice: "chatbot.voiceOwn" }
      : { blocked: true, notice: "chatbot.voiceOff" };
  }
  return { blocked: false, notice: "chatbot.voiceShared" };
};

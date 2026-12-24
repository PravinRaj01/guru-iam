// The coach's data: conversations, their messages, sending a message, and
// where a voice note goes. Sending shows the member's message at once, swaps
// in the saved rows when the reply arrives, and refreshes the rest of the app
// when the coach's tools may have changed something (the web's useCoachChat).
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { chatWithCoach, getAiModel, type CoachReply } from "@guru/shared/api/aiService";
import { listConversations, listMessages, type ChatMessage } from "@guru/shared/api/chatService";
import { ApiError } from "@guru/shared/api/client";
import type { TranslationKey } from "@guru/shared/i18n";

import { isNetworkError } from "@/lib/problem";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";

export const CONVERSATIONS_KEY = ["conversations"] as const;
export const messagesKey = (id: string | null) => ["chat-messages", id] as const;
/** Which models answer: read here and in Settings → AI. */
export const AI_MODEL_KEY = ["ai-model"] as const;

// Not refetched after a tool runs: the chat updates itself, and these would
// each spend another model call.
const KEEP = new Set(["chat-messages", "conversations", "ai-motivation", "proactive-check", "ai-model"]);

export const useConversations = () => useQuery({ queryKey: CONVERSATIONS_KEY, queryFn: () => listConversations() });

// Fresh for 30 s, so a chat filled in here (a new one, a reply) isn't reloaded
// over the top the moment the screen shows it.
export const useMessages = (id: string | null) =>
  useQuery({ queryKey: messagesKey(id), queryFn: () => listMessages(id!), enabled: !!id, staleTime: 30_000 });

export function useSendToCoach() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { t } = useLanguage();

  const friendly = (error: unknown): string => {
    if (!(error instanceof ApiError))
      return t(isNetworkError(error) ? "mobile.needsConnection" : "auth.somethingWrong");
    if (error.status === 404) return t("mobile.coach.gone");
    if (error.status === 503) return t("mobile.coach.unavailable");
    return error.message || t("mobile.coach.unavailable"); // 429 carries the server's own words
  };

  /** Throws an Error whose message is ready to show; nothing is saved then. */
  return async (conversationId: string, text: string): Promise<CoachReply> => {
    const key = messagesKey(conversationId);
    const pending: ChatMessage = {
      id: `pending-${Date.now()}`,
      user_id: user?.id ?? "",
      conversation_id: conversationId,
      role: "user",
      content: text,
      metadata: null,
      created_at: new Date().toISOString(),
    };
    const without = (rows: ChatMessage[] | undefined) => (rows ?? []).filter((m) => m.id !== pending.id);
    // A fetch already on its way (a chat just made) mustn't overwrite the message.
    await queryClient.cancelQueries({ queryKey: key });
    queryClient.setQueryData<ChatMessage[]>(key, (rows) => [...(rows ?? []), pending]);

    let reply: CoachReply;
    try {
      reply = await chatWithCoach(conversationId, text);
    } catch (error) {
      queryClient.setQueryData<ChatMessage[]>(key, without);
      throw new Error(friendly(error));
    }
    // A load that started while waiting has the rows from before this save.
    await queryClient.cancelQueries({ queryKey: key });
    queryClient.setQueryData<ChatMessage[]>(key, (rows) => [...without(rows), reply.user_message, reply.message]);
    void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY }); // it moved to the top
    if (reply.tools_used.length > 0) {
      // Tools can add check-ins, goals, journal entries and coping logs.
      void queryClient.invalidateQueries({ predicate: (q) => !KEEP.has(String(q.queryKey[0])) });
    }
    return reply;
  };
}

export interface VoiceDestination {
  /** True while unknown, and when voice notes can't go anywhere. */
  blocked: boolean;
  /** Where a recording goes, said beside the microphone; null when unknown. */
  notice: TranslationKey | null;
}

/** The web's useVoiceDestination: shared models, the member's own, or off. */
export function useVoiceDestination(): VoiceDestination {
  const model = useQuery({ queryKey: AI_MODEL_KEY, queryFn: getAiModel, staleTime: 5 * 60_000 });
  if (model.isPending) return { blocked: true, notice: null };
  if (!model.data) return { blocked: false, notice: null }; // couldn't be read; the server still routes it
  if (model.data.mode === "own")
    return model.data.transcribe_model
      ? { blocked: false, notice: "chatbot.voiceOwn" }
      : { blocked: true, notice: "chatbot.voiceOff" };
  return { blocked: false, notice: "chatbot.voiceShared" };
}

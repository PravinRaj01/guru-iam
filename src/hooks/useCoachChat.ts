// Sends one message to the AI coach for the chat page and the chathead. The
// server saves both turns; this shows the user's message straight away, swaps
// in the saved rows when the reply arrives, and refreshes the rest of the app
// when the coach's tools may have changed something.
import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, getStoredSession } from "@/services/apiClient";
import { chatWithCoach, type CoachReply } from "@guru/shared/api/aiService";
import type { ChatMessage } from "@guru/shared/api/chatService";

// Not refetched after a tool runs: the chat updates itself, and these two
// would each spend another model call (the motivation card, the proactive check).
const KEEP = new Set(["chat-messages", "conversations", "ai-motivation", "proactive-check"]);

const friendlyError = (error: unknown): Error => {
  if (error instanceof ApiError) {
    if (error.status === 404) return new Error("This conversation no longer exists. Start a new one.");
    if (error.status === 503) return new Error("The AI coach isn't available right now. Please try again later.");
    // 429 carries the server's own wording ("taking a breather").
  }
  return error instanceof Error ? error : new Error("The AI coach didn't answer. Please try again.");
};

export const useCoachChat = () => {
  const queryClient = useQueryClient();

  return useCallback(
    async (conversationId: string, text: string): Promise<CoachReply> => {
      const key = ["chat-messages", conversationId];
      const pending: ChatMessage = {
        id: `temp-user-${Date.now()}`,
        user_id: getStoredSession()?.user.id ?? "",
        conversation_id: conversationId,
        role: "user",
        content: text,
        metadata: null,
        created_at: new Date().toISOString(),
      };
      const without = (rows: ChatMessage[] | undefined) => (rows ?? []).filter((m) => m.id !== pending.id);
      queryClient.setQueryData<ChatMessage[]>(key, (rows) => [...(rows ?? []), pending]);

      let reply: CoachReply;
      try {
        reply = await chatWithCoach(conversationId, text);
      } catch (error) {
        // Nothing was saved, so the message leaves the list too.
        queryClient.setQueryData<ChatMessage[]>(key, without);
        throw friendlyError(error);
      }

      queryClient.setQueryData<ChatMessage[]>(key, (rows) => [
        ...without(rows),
        reply.user_message,
        reply.message,
      ]);
      queryClient.invalidateQueries({ queryKey: ["conversations"] }); // it moved to the top
      if (reply.tools_used.length > 0) {
        // Tools can add check-ins, goals, journal entries, coping logs and
        // achievements; only the queries on screen refetch.
        queryClient.invalidateQueries({ predicate: (q) => !KEEP.has(String(q.queryKey[0])) });
      }
      return reply;
    },
    [queryClient],
  );
};

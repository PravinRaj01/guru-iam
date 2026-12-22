// AI chat history of the signed-in user: conversations and their messages.
// Rows keep the table's column names, as the old queries returned them.
import { apiClient } from "@/services/apiClient";

export interface Conversation {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  user_id: string;
  conversation_id: string | null;
  role: "user" | "assistant";
  content: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

/** Most recently active first. */
/** The title the server gives a new conversation (models/chat.py); shown translated as "New chat". */
export const DEFAULT_CHAT_TITLE = "New Conversation";

/** A conversation's title to show, or null while it still has the server's default. */
export const customTitle = (title: string | null | undefined): string | null =>
  title && title !== DEFAULT_CHAT_TITLE ? title : null;

export const listConversations = (options: { limit?: number } = {}): Promise<Conversation[]> =>
  apiClient.get<Conversation[]>("/conversations", { params: options });

/** Rejects (404) when the conversation isn't the user's. */
export const getConversation = (conversationId: string): Promise<Conversation> =>
  apiClient.get<Conversation>(`/conversations/${conversationId}`);

export const createConversation = (title?: string): Promise<Conversation> =>
  apiClient.post<Conversation>("/conversations", title ? { title } : {});

export const renameConversation = (conversationId: string, title: string): Promise<Conversation> =>
  apiClient.patch<Conversation>(`/conversations/${conversationId}`, { title });

/** Deletes its messages too. */
export const deleteConversation = (conversationId: string): Promise<void> =>
  apiClient.delete<void>(`/conversations/${conversationId}`);

/** Oldest first. Messages are added by the coach route (`chatWithCoach`), which saves both turns. */
export const listMessages = (conversationId: string): Promise<ChatMessage[]> =>
  apiClient.get<ChatMessage[]>(`/conversations/${conversationId}/messages`);

export const clearMessages = (conversationId: string): Promise<void> =>
  apiClient.delete<void>(`/conversations/${conversationId}/messages`);

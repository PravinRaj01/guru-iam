import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { auth } from "@guru/shared/api/authService";
import { getMyProfile, type NotificationPreferences } from "@guru/shared/api/profileService";
import { useQuery } from "@tanstack/react-query";
import type { ChatbotState } from "@/components/chatbot/ChatbotDrawer";

export interface ChatHeadPosition {
  x: number;
  /** Distance from the top in px once dragged; null keeps it in the bottom corner (#154). */
  y: number | null;
  side: "left" | "right";
}

interface ChatHeadContextType {
  isEnabled: boolean;
  isOpen: boolean;
  /** How the chat drawer is shown: closed, a small window, docked, or full. */
  chatState: ChatbotState;
  setChatState: (state: ChatbotState) => void;
  unreadCount: number;
  position: ChatHeadPosition;
  openChat: (state?: Exclude<ChatbotState, "closed">) => void;
  closeChat: () => void;
  setPosition: (pos: ChatHeadPosition) => void;
  incrementUnread: () => void;
  clearUnread: () => void;
}

const ChatHeadContext = createContext<ChatHeadContextType | undefined>(undefined);

const DEFAULT_POSITION: ChatHeadPosition = {
  x: 0,
  y: null,
  side: "right"
};

export const ChatHeadProvider = ({ children }: { children: ReactNode }) => {
  const [chatState, setChatState] = useState<ChatbotState>("closed");
  const isOpen = chatState !== "closed";
  const [unreadCount, setUnreadCount] = useState(0);
  const [position, setPositionState] = useState<ChatHeadPosition>(() => {
    const stored = localStorage.getItem("chat_head_position");
    if (stored) {
      try {
        return JSON.parse(stored);
      } catch {
        return DEFAULT_POSITION;
      }
    }
    return DEFAULT_POSITION;
  });

  // Fetch user's chat head setting
  const { data: profile } = useQuery({
    queryKey: ["profile-chat-head"],
    queryFn: async () => {
      const { data: { user } } = await auth.getUser();
      if (!user) return null;

      const data = await getMyProfile().catch(() => null);

      return data;
    },
    staleTime: 1000 * 60 * 5, // 5 minutes
  });

  const isEnabled = (profile?.notification_preferences as NotificationPreferences | null | undefined)?.chat_head_enabled ?? true;

  const setPosition = (pos: ChatHeadPosition) => {
    setPositionState(pos);
    localStorage.setItem("chat_head_position", JSON.stringify(pos));
  };

  const openChat = (state: Exclude<ChatbotState, "closed"> = "mini") => {
    setChatState(state);
    clearUnread();
  };

  const closeChat = () => {
    setChatState("closed");
  };

  const incrementUnread = () => {
    if (!isOpen) {
      setUnreadCount(prev => prev + 1);
    }
  };

  const clearUnread = () => {
    setUnreadCount(0);
  };

  return (
    <ChatHeadContext.Provider
      value={{
        isEnabled,
        isOpen,
        chatState,
        setChatState,
        unreadCount,
        position,
        openChat,
        closeChat,
        setPosition,
        incrementUnread,
        clearUnread,
      }}
    >
      {children}
    </ChatHeadContext.Provider>
  );
};

export const useChatHead = () => {
  const context = useContext(ChatHeadContext);
  if (context === undefined) {
    throw new Error("useChatHead must be used within a ChatHeadProvider");
  }
  return context;
};

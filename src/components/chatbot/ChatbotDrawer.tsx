import { useState, useEffect } from "react";
import { useNavigate } from "react-router";
import {
  clearMessages,
  createConversation,
  deleteConversation,
  listConversations,
  listMessages,
  type Conversation,
} from "@guru/shared/api/chatService";
import { auth } from "@guru/shared/api/authService";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { useCoachChat } from "@/hooks/useCoachChat";
import ChatbotMiniView from "./ChatbotMiniView";
import ChatbotFullView from "./ChatbotFullView";

export type ChatbotState = 'closed' | 'mini' | 'sidebar' | 'full';

interface ChatbotDrawerProps {
  state: ChatbotState;
  onStateChange: (state: ChatbotState) => void;
  /** The side the chat head rests on; on desktop the chat opens there (#162). */
  side?: "left" | "right";
}

const ChatbotDrawer = ({ state, onStateChange, side = "right" }: ChatbotDrawerProps) => {
  const navigate = useNavigate();
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const streamingMessage = ""; // the coach answers in one piece; no streaming yet
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const { t } = useLanguage();

  // Fetch or create default conversation
  useEffect(() => {
    const initConversation = async () => {
      if (state === 'closed') return;
      
      const { data: { user } } = await auth.getUser();
      if (!user) return;

      const conversations = await listConversations({ limit: 1 }).catch(() => null);

      if (conversations && conversations.length > 0) {
        setCurrentConversationId(conversations[0].id);
      } else {
        // Create first conversation
        const newConv = await createConversation().catch(() => null);
        
        if (newConv) setCurrentConversationId(newConv.id);
      }
    };

    initConversation();
  }, [state]);

  const { data: conversations } = useQuery({
    queryKey: ["conversations"],
    queryFn: async () => {
      const { data: { user } } = await auth.getUser();
      if (!user) throw new Error("Not authenticated");

      return listConversations();
    },
    enabled: state !== 'closed',
  });

  const { data: messages, isLoading } = useQuery({
    queryKey: ["chat-messages", currentConversationId],
    queryFn: async () => {
      const { data: { user } } = await auth.getUser();
      if (!user || !currentConversationId) throw new Error("Not authenticated");

      return listMessages(currentConversationId);
    },
    enabled: state !== 'closed' && !!currentConversationId,
  });

  const handleConversationTitleChange = (convId: string, newTitle: string) => {
    queryClient.setQueryData<Conversation[]>(['conversations'], (oldData) => {
      if (!oldData) return [];
      return oldData.map(conv => 
        conv.id === convId ? { ...conv, title: newTitle } : conv
      );
    });
  };

  const sendToCoach = useCoachChat();

  const handleSend = async (message?: string) => {
    const messageToSend = message || input.trim();
    if (!messageToSend || streaming || !currentConversationId) return;

    setInput("");
    setStreaming(true);
    try {
      await sendToCoach(currentConversationId, messageToSend);
    } catch (error) {
      setInput(messageToSend); // nothing was saved: give the text back to retry
      toast({
        title: "Message not sent",
        description: `${(error as Error).message} Your message is still in the box.`,
        variant: "destructive",
      });
    } finally {
      setStreaming(false);
    }
  };

  const handleNewConversation = async () => {
    const newConv = await createConversation().catch(() => null);

    if (newConv) {
      setCurrentConversationId(newConv.id);
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    await deleteConversation(convId).catch(() => undefined); // its messages go with it
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
    
    if (convId === currentConversationId && conversations && conversations.length > 1) {
      const nextConv = conversations.find(c => c.id !== convId);
      setCurrentConversationId(nextConv?.id || null);
    }
  };

  const handleClearChat = async () => {
    if (!currentConversationId) return;
    
    await clearMessages(currentConversationId).catch(() => undefined);
    
    queryClient.invalidateQueries({ queryKey: ["chat-messages", currentConversationId] });
    
    toast({
      title: "Chat cleared",
      description: "All messages have been removed from this conversation.",
    });
  };

  const handleExpandToSidebar = () => onStateChange('sidebar');
  const handleExpandToFull = () => {
    // Navigate to full-screen AI Agent page
    onStateChange('closed');
    navigate('/ai-agent');
  };
  const handleMinimize = () => onStateChange('mini');
  const handleClose = () => onStateChange('closed');

  const fullView = (
    <ChatbotFullView
      messages={messages || []}
      streamingMessage={streamingMessage}
      streaming={streaming}
      input={input}
      onInputChange={setInput}
      onSend={handleSend}
      onMinimize={isMobile ? undefined : handleMinimize}
      onExpandToFull={handleExpandToFull}
      onClose={handleClose}
      onQuickAction={handleSend}
      isLoading={isLoading}
      isSidebarMode={!isMobile && state === 'sidebar'}
      conversations={conversations || []}
      currentConversationId={currentConversationId}
      onConversationChange={setCurrentConversationId}
      onNewConversation={handleNewConversation}
      onDeleteConversation={handleDeleteConversation}
      onClearChat={handleClearChat}
      onConversationTitleChange={handleConversationTitleChange}
    />
  );

  // On a phone the chat is a bottom sheet (#198): nearly full height, the page
  // stepping back behind it, and a swipe down (on the handle or the header, or
  // on the messages once they're scrolled to the top) closes it.
  if (isMobile) {
    return (
      <Drawer open={state !== 'closed'} onOpenChange={(open) => !open && handleClose()}>
        <DrawerContent
          aria-describedby={undefined}
          className="z-100 h-[calc(100dvh-env(safe-area-inset-top)-0.75rem)] pb-[env(safe-area-inset-bottom)]"
        >
          <DrawerTitle className="sr-only">{t("nav.coach")}</DrawerTitle>
          <div className="min-h-0 flex-1">{fullView}</div>
        </DrawerContent>
      </Drawer>
    );
  }

  if (state === 'closed') return null;

  const effectiveState = state;

  return (
    <div 
      className={cn(
        "fixed transition-all duration-300",
        effectiveState === 'full' ? "inset-0 z-100" :
        cn(
          "z-50 animate-in fade-in zoom-in-95 duration-200 motion-reduce:animate-none",
          side === "left" ? "left-4 origin-bottom-left" : "right-4 origin-bottom-right",
          effectiveState === 'sidebar' ? "top-4 bottom-4" : "bottom-4",
        )
      )}
      data-side={effectiveState === 'full' ? undefined : side}
    >
      <Card 
        className={cn(
          "shadow-2xl transition-all duration-300 border-primary/20 flex flex-col overflow-hidden",
          effectiveState === 'full' ? "w-full h-full" :
          effectiveState === 'sidebar' ? "w-[400px] lg:w-[500px] h-full max-w-[calc(100vw-280px)]" :
          "w-[400px] h-[500px]"
        )}
      >
        {effectiveState === 'mini' ? (
          <ChatbotMiniView
            messages={messages || []}
            streamingMessage={streamingMessage}
            streaming={streaming}
            input={input}
            onInputChange={setInput}
            onSend={handleSend}
            onExpandToSidebar={handleExpandToSidebar}
            onQuickAction={handleSend}
            onClose={handleClose}
          />
        ) : (
          fullView
        )}
      </Card>
    </div>
  );
};

export default ChatbotDrawer;
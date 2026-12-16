import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  addMessage,
  clearMessages,
  createConversation,
  deleteConversation,
  listConversations,
  listMessages,
} from "@/services/chatService";
import { auth } from "@/services/authService";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { useSidebar } from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/use-mobile";
import { useLanguage } from "@/contexts/LanguageContext";
import ChatbotMiniView from "./ChatbotMiniView";
import ChatbotFullView from "./ChatbotFullView";

export type ChatbotState = 'closed' | 'mini' | 'sidebar' | 'full';

interface ChatbotDrawerProps {
  state: ChatbotState;
  onStateChange: (state: ChatbotState) => void;
}

const ChatbotDrawer = ({ state, onStateChange }: ChatbotDrawerProps) => {
  const navigate = useNavigate();
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamingMessage, setStreamingMessage] = useState("");
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { state: sidebarState } = useSidebar();
  const isMobile = useIsMobile();
  const { language } = useLanguage();
  const sidebarWidth = sidebarState === "collapsed" ? "left-16" : "left-60";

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
    queryClient.setQueryData(['conversations'], (oldData: any[] | undefined) => {
      if (!oldData) return [];
      return oldData.map(conv => 
        conv.id === convId ? { ...conv, title: newTitle } : conv
      );
    });
  };

  const saveMessageMutation = useMutation({
    mutationFn: async ({ role, content }: { role: "user" | "assistant"; content: string }) => {
      if (!currentConversationId) throw new Error("No conversation selected");
      // The server also moves the conversation to the top of the list.
      await addMessage(currentConversationId, { role, content });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["chat-messages", currentConversationId] });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });

  const handleSend = async (message?: string) => {
    const messageToSend = message || input.trim();
    if (!messageToSend || streaming || !currentConversationId) return;

    const userInput = messageToSend;
    setInput("");
    setStreaming(true);
    setStreamingMessage("");

    try {
      const { data: { user } } = await auth.getUser();
      if (!user) throw new Error("Not authenticated");

      // Immediately add user message to UI
      const userMessage = {
        id: `temp-user-${Date.now()}`,
        role: "user",
        content: userInput,
        created_at: new Date().toISOString(),
        conversation_id: currentConversationId,
        user_id: user.id,
      };

      // Get current messages BEFORE adding optimistic update
      const currentMessages = queryClient.getQueryData<any[]>(["chat-messages", currentConversationId]) || [];
      
      queryClient.setQueryData(["chat-messages", currentConversationId], [...currentMessages, userMessage]);

      // Save user message to DB
      await saveMessageMutation.mutateAsync({ role: "user", content: userInput });

      // Build conversation history from EXISTING messages (not including the one we just added)
      const conversationHistory = currentMessages.map(m => ({ 
        role: m.role, 
        content: m.content 
      }));

      const { data: { session } } = await auth.getSession();
      const response = await fetch(
        `https://jivpbjhroujuoatdqtpx.supabase.co/functions/v1/chat-with-ai`,
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${session?.access_token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: userInput,
            conversationHistory: conversationHistory,
            preferred_language: language,
          }),
        }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        if (response.status === 429) {
          throw new Error("Rate limits exceeded. Please try again later.");
        }
        if (response.status === 402) {
          throw new Error("AI usage limit reached. Please add credits to continue.");
        }
        throw new Error(errorData.error || "Failed to get AI response");
      }

      // Parse JSON response
      const data = await response.json();
      const aiResponse = data.response || data.choices?.[0]?.message?.content || "";
      const toolsUsed = data.tools_used || [];
      
      if (aiResponse) {
        // Save assistant message with metadata
        await addMessage(currentConversationId, {
          role: "assistant",
          content: aiResponse,
          metadata: { tools_used: toolsUsed, response_time_ms: data.response_time_ms },
        });
        
        // Refresh messages from DB to ensure sync
        queryClient.invalidateQueries({ queryKey: ["chat-messages", currentConversationId] });
        
        // Also invalidate goals/check-ins if tools were used
        if (toolsUsed.length > 0) {
          queryClient.invalidateQueries({ queryKey: ["goals"] });
          queryClient.invalidateQueries({ queryKey: ["check-ins"] });
          queryClient.invalidateQueries({ queryKey: ["journal-entries"] });
        }
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
      // Refresh messages on error to restore correct state
      queryClient.invalidateQueries({ queryKey: ["chat-messages", currentConversationId] });
    } finally {
      setStreaming(false);
      setStreamingMessage("");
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

  if (state === 'closed') return null;

  // On mobile, always use full screen view
  const effectiveState = isMobile ? 'full' : state;

  return (
    <div 
      className={cn(
        "fixed transition-all duration-300",
        isMobile ? "inset-0 z-[100]" : (
          effectiveState === 'full' ? `inset-y-0 right-0 ${sidebarWidth} z-[100]` :
          effectiveState === 'sidebar' ? "top-4 right-4 bottom-4 z-50" :
          "bottom-4 right-4 z-50"
        )
      )}
    >
      <Card 
        className={cn(
          "shadow-2xl transition-all duration-300 border-primary/20 flex flex-col overflow-hidden",
          isMobile ? "w-full h-full rounded-none" : (
            effectiveState === 'full' ? "w-full h-full" :
            effectiveState === 'sidebar' ? "w-[400px] lg:w-[500px] h-full max-w-[calc(100vw-280px)]" :
            "w-[400px] h-[500px]"
          )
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
        )}
      </Card>
    </div>
  );
};

export default ChatbotDrawer;
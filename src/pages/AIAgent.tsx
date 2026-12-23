import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useToast } from "@/hooks/use-toast";
import { useNavigate, useSearchParams } from "react-router";
import {
  clearMessages,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  listMessages,
  renameConversation,
} from "@guru/shared/api/chatService";
import { auth } from "@guru/shared/api/authService";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useIsMobile } from "@/hooks/use-mobile";
import { useCoachChat } from "@/hooks/useCoachChat";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { useVoiceRecording } from "@/hooks/useVoiceRecording";
import { useVoiceDestination } from "@/hooks/useAiModel";
import { useLanguage } from "@/contexts/LanguageContext";
import { fill } from "@guru/shared/i18n";
import ConversationList from "@/components/ai-agent/ConversationList";
import ChatView from "@/components/ai-agent/ChatView";

const AIAgent = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const isMobile = useIsMobile();
  
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const streamingMessage = ""; // the coach answers in one piece; no streaming yet
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [conversationToDelete, setConversationToDelete] = useState<string | null>(null);
  const [showConversationList, setShowConversationList] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  
  // Rename dialog
  const [showRenameDialog, setShowRenameDialog] = useState(false);
  const [conversationToRename, setConversationToRename] = useState<string | null>(null);
  const [newConversationTitle, setNewConversationTitle] = useState("");

  // Voice recording
  const handleTranscription = useCallback((text: string) => {
    setInput(text);
  }, []);
  
  const { isRecording, isProcessing, startRecording, stopRecording } = useVoiceRecording(handleTranscription);
  const { t } = useLanguage();
  const voiceDestination = useVoiceDestination();
  const voice = useMemo(
    () => ({ blocked: voiceDestination.blocked, notice: voiceDestination.notice ? t(voiceDestination.notice) : "" }),
    [voiceDestination.blocked, voiceDestination.notice, t],
  );

  // Read through a ref so the phone/desktop switch (useIsMobile starts as
  // undefined) doesn't re-run the effect below.
  const isMobileRef = useRef(isMobile);
  isMobileRef.current = isMobile;
  // The default conversation is picked (or created) once per visit. Without
  // this, each re-run of the effect created another empty conversation (#26).
  const defaultPicked = useRef(false);

  // Open the conversation from a deep link (a notification), or else the
  // latest one, or else a new one.
  useEffect(() => {
    const conversationParam = searchParams.get("conversation");
    if (!conversationParam && defaultPicked.current) return;
    defaultPicked.current = true;

    const initConversation = async () => {
      const { data: { user } } = await auth.getUser();
      if (!user) {
        navigate("/auth");
        return;
      }

      if (conversationParam) {
        // Clear the param so the link isn't followed again on the next render.
        setSearchParams({}, { replace: true });
        // Only the user's own conversations are returned; anything else is a 404.
        const targetConv = await getConversation(conversationParam).catch(() => null);
        if (targetConv) {
          setCurrentConversationId(conversationParam);
          if (isMobileRef.current) setShowConversationList(false);
          return;
        }
      }

      const conversations = await listConversations({ limit: 1 }).catch(() => null);

      if (conversations && conversations.length > 0) {
        setCurrentConversationId(conversations[0].id);
        if (!isMobileRef.current) setShowConversationList(true);
      } else {
        const newConv = await createConversation().catch(() => null);
        if (newConv) {
          setCurrentConversationId(newConv.id);
          queryClient.invalidateQueries({ queryKey: ["conversations"] });
        }
      }
    };

    initConversation();
  }, [navigate, searchParams, setSearchParams, queryClient]);

  // Maintain input focus after state changes
  useEffect(() => {
    if (!streaming && !isRecording && !isProcessing && inputRef.current) {
      // Small delay to ensure re-renders complete
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 10);
      return () => clearTimeout(timer);
    }
  }, [streaming, isRecording, isProcessing]);

  // Handle input change with stable callback
  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setInput(e.target.value);
  }, []);

  const {
    data: conversations,
    isError: conversationsFailed,
    refetch: refetchConversations,
  } = useQuery({
    queryKey: ["conversations"],
    queryFn: async () => {
      const { data: { user } } = await auth.getUser();
      if (!user) throw new Error("Not authenticated");

      return listConversations();
    },
  });

  const {
    data: messages,
    isLoading,
    isError: messagesFailed,
    refetch: refetchMessages,
  } = useQuery({
    queryKey: ["chat-messages", currentConversationId],
    queryFn: async () => {
      const { data: { user } } = await auth.getUser();
      if (!user || !currentConversationId) throw new Error("Not authenticated");

      return listMessages(currentConversationId);
    },
    enabled: !!currentConversationId,
  });

  // Scroll to the newest message, and to "Thinking..." while the coach answers.
  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming, showConversationList]); // the list hides the chat on phones

  const filteredConversations = conversations?.filter(conv => 
    conv.title?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const sendToCoach = useCoachChat();

  const handleSend = useCallback(async (message?: string) => {
    const messageToSend = message || input.trim();
    if (!messageToSend || streaming || !currentConversationId) return;

    setInput("");
    setStreaming(true);
    try {
      await sendToCoach(currentConversationId, messageToSend);
    } catch (error) {
      setInput(messageToSend); // nothing was saved: give the text back to retry
      toast({
        title: t("chatbot.notSent"),
        description: fill(t("chatbot.notSentHint"), { error: (error as Error).message }),
        variant: "destructive",
      });
    } finally {
      setStreaming(false);
    }
  }, [input, streaming, currentConversationId, sendToCoach, toast, t]);

  const handleNewConversation = useCallback(async () => {
    const newConv = await createConversation().catch(() => null);

    if (newConv) {
      setCurrentConversationId(newConv.id);
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      if (isMobile) setShowConversationList(false);
    }
  }, [queryClient, isMobile]);

  const handleSelectConversation = useCallback((convId: string) => {
    setCurrentConversationId(convId);
    if (isMobile) setShowConversationList(false);
  }, [isMobile]);

  const handleDeleteConversation = useCallback(async (convId: string) => {
    await deleteConversation(convId).catch(() => undefined); // its messages go with it
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
    
    if (convId === currentConversationId && conversations && conversations.length > 1) {
      const nextConv = conversations.find(c => c.id !== convId);
      setCurrentConversationId(nextConv?.id || null);
    }
  }, [currentConversationId, conversations, queryClient]);

  const handleRenameConversation = useCallback(async () => {
    if (!conversationToRename || !newConversationTitle.trim()) return;
    
    try {
      await renameConversation(conversationToRename, newConversationTitle.trim());
    } catch (error) {
      toast({
        title: t("chatbot.renameFailed"),
        description: (error as Error).message,
        variant: "destructive",
      });
      return;
    }
    
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
    setShowRenameDialog(false);
    setConversationToRename(null);
    setNewConversationTitle("");
    
    toast({ title: t("chatbot.renamed") });
  }, [conversationToRename, newConversationTitle, queryClient, toast, t]);

  const handleClearChat = useCallback(async () => {
    if (!currentConversationId) return;
    
    await clearMessages(currentConversationId).catch(() => undefined);
    
    queryClient.invalidateQueries({ queryKey: ["chat-messages", currentConversationId] });
    
    toast({ title: t("chatbot.cleared"), description: t("chatbot.clearedHint") });
  }, [currentConversationId, queryClient, toast, t]);

  const handleVoiceToggle = useCallback(() => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  }, [isRecording, startRecording, stopRecording]);

  const openRenameDialog = useCallback((convId: string, currentTitle: string) => {
    setConversationToRename(convId);
    setNewConversationTitle(currentTitle);
    setShowRenameDialog(true);
  }, []);

  const handleSearchChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
  }, []);

  return (
    <>
      {/* Delete Dialog */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("chatbot.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("chatbot.deleteDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (conversationToDelete) {
                  handleDeleteConversation(conversationToDelete);
                  setShowDeleteDialog(false);
                  setConversationToDelete(null);
                }
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t("chatbot.deleteConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Rename Dialog */}
      <Dialog open={showRenameDialog} onOpenChange={setShowRenameDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("chatbot.renameTitle")}</DialogTitle>
            <DialogDescription>{t("chatbot.renameHint")}</DialogDescription>
          </DialogHeader>
          <Input
            value={newConversationTitle}
            onChange={(e) => setNewConversationTitle(e.target.value)}
            placeholder={t("chatbot.renamePlaceholder")}
            aria-label={t("chatbot.renamePlaceholder")}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                handleRenameConversation();
              }
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRenameDialog(false)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={handleRenameConversation} disabled={!newConversationTitle.trim()}>
              {t("chatbot.renameSave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Layout */}
      <div className="flex h-full">
        {/* Mobile: Show either list or chat */}
        {isMobile ? (
          showConversationList ? (
            <div className="w-full h-full">
              <ConversationList
                isMobile={isMobile}
                searchQuery={searchQuery}
                handleSearchChange={handleSearchChange}
                searchInputRef={searchInputRef}
                filteredConversations={filteredConversations}
                currentConversationId={currentConversationId}
                handleSelectConversation={handleSelectConversation}
                handleNewConversation={handleNewConversation}
                openRenameDialog={openRenameDialog}
                setConversationToDelete={setConversationToDelete}
                setShowDeleteDialog={setShowDeleteDialog}
                conversationsCount={conversations?.length || 0}
                loadError={conversationsFailed}
                onRetry={() => void refetchConversations()}
              />
            </div>
          ) : (
            <div className="w-full h-full">
              <ChatView
                isMobile={isMobile}
                onShowConversations={() => setShowConversationList(true)}
                currentConversationId={currentConversationId}
                conversations={conversations}
                messages={messages}
                messagesLoading={isLoading}
                messagesError={messagesFailed}
                onRetryMessages={() => void refetchMessages()}
                input={input}
                handleInputChange={handleInputChange}
                streaming={streaming}
                streamingMessage={streamingMessage}
                handleSend={handleSend}
                handleClearChat={handleClearChat}
                inputRef={inputRef}
                scrollRef={scrollRef}
                isRecording={isRecording}
                isProcessing={isProcessing}
                handleVoiceToggle={handleVoiceToggle}
                voice={voice}
              />
            </div>
          )
        ) : (
          /* Desktop: Resizable panels */
          <ResizablePanelGroup direction="horizontal" className="h-full">
            <ResizablePanel defaultSize={25} minSize={15} maxSize={40} className="hidden md:block">
              <ConversationList
                isMobile={isMobile}
                searchQuery={searchQuery}
                handleSearchChange={handleSearchChange}
                searchInputRef={searchInputRef}
                filteredConversations={filteredConversations}
                currentConversationId={currentConversationId}
                handleSelectConversation={handleSelectConversation}
                handleNewConversation={handleNewConversation}
                openRenameDialog={openRenameDialog}
                setConversationToDelete={setConversationToDelete}
                setShowDeleteDialog={setShowDeleteDialog}
                conversationsCount={conversations?.length || 0}
                loadError={conversationsFailed}
                onRetry={() => void refetchConversations()}
              />
            </ResizablePanel>
            <ResizableHandle withHandle className="hidden md:flex" />
            <ResizablePanel defaultSize={75} minSize={50}>
              <ChatView
                isMobile={isMobile}
                currentConversationId={currentConversationId}
                conversations={conversations}
                messages={messages}
                messagesLoading={isLoading}
                messagesError={messagesFailed}
                onRetryMessages={() => void refetchMessages()}
                input={input}
                handleInputChange={handleInputChange}
                streaming={streaming}
                streamingMessage={streamingMessage}
                handleSend={handleSend}
                handleClearChat={handleClearChat}
                inputRef={inputRef}
                scrollRef={scrollRef}
                isRecording={isRecording}
                isProcessing={isProcessing}
                handleVoiceToggle={handleVoiceToggle}
                voice={voice}
              />
            </ResizablePanel>
          </ResizablePanelGroup>
        )}
      </div>
    </>
  );
};

export default AIAgent;

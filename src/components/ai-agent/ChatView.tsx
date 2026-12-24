// The coach's chat pane (#129): who answers and crisis help in the header, the
// messages, then at most four quick actions right above the input.
import { memo, type RefObject } from "react";
import { Link } from "react-router";
import { ArrowLeft, Bot, Cpu, Loader2, Mic, MicOff, Send, Trash2, Users } from "lucide-react";
import { ErrorState } from "@/components/blocks/ErrorState";
import ChatMessage from "@/components/chatbot/ChatMessage";
import { CrisisHelp } from "@/components/chatbot/CrisisHelp";
import QuickActions from "@/components/chatbot/QuickActions";
import StorageImage from "@/components/StorageImage";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAiModel } from "@/hooks/useAiModel";
import { cn } from "@/lib/utils";
import { customTitle } from "@guru/shared/api/chatService";

interface ChatMessage {
  id: string;
  role: string;
  content: string;
  /** What the coach made, for the buttons under its reply (#270). */
  metadata?: Record<string, unknown> | null;
}

interface Conversation {
  id: string;
  title: string | null;
}

interface ChatViewProps {
  isMobile: boolean;
  /** On a phone, goes back from the chat to the list of conversations. */
  onShowConversations?: () => void;
  currentConversationId: string | null;
  conversations: Conversation[] | undefined;
  messages: ChatMessage[] | undefined;
  messagesLoading: boolean;
  /** This conversation's messages couldn't be loaded (#13). */
  messagesError?: boolean;
  onRetryMessages?: () => void;
  input: string;
  handleInputChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  streaming: boolean;
  streamingMessage: string;
  handleSend: (message?: string) => void;
  handleClearChat: () => void;
  inputRef: RefObject<HTMLTextAreaElement>;
  scrollRef: RefObject<HTMLDivElement>;
  isRecording: boolean;
  isProcessing: boolean;
  handleVoiceToggle: () => void;
  /** Where voice notes go, already translated (empty while unknown); blocked while unknown
   * and when they can't go anywhere. */
  voice: { blocked: boolean; notice: string };
}

const CoachAvatar = ({ className, iconClassName }: { className: string; iconClassName: string }) => (
  <Avatar className={cn("border-2 border-primary/20 bg-card", className)}>
    <StorageImage
      bucket="logos"
      path="logo.webp"
      alt=""
      className="h-full w-full object-contain p-1"
      fallback={
        <AvatarFallback className="bg-gradient-primary">
          <Bot className={cn("text-primary-foreground", iconClassName)} aria-hidden />
        </AvatarFallback>
      }
    />
  </Avatar>
);

/** Which models answer: the shared ones or the member's own (AI_PLAN.md §6a). Links to the setting. */
function ModelChip() {
  const { t } = useLanguage();
  const { data } = useAiModel();
  if (!data) return null; // unknown: no chip is better than a wrong one
  const own = data.mode === "own";
  const Icon = own ? Cpu : Users;
  return (
    <Link
      to="/settings#ai-model"
      title={t("chatbot.model.change")}
      className="inline-flex max-w-full items-center gap-1 rounded-full border bg-card/60 px-2 py-0.5 text-xs text-muted-foreground hover:border-primary/40 hover:text-foreground"
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden />
      <span className="truncate">{t(own ? "chatbot.model.own" : "chatbot.model.shared")}</span>
    </Link>
  );
}

const TypingIndicator = ({ label }: { label: string }) => (
  <div className="flex items-center gap-2 px-4 py-2" role="status" aria-label={label}>
    <CoachAvatar className="h-8 w-8" iconClassName="h-4 w-4" />
    <div className="flex items-center gap-1.5" aria-hidden>
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground" />
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground delay-200" />
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground delay-400" />
    </div>
  </div>
);

const ChatView = memo(function ChatView({
  isMobile,
  onShowConversations,
  currentConversationId,
  conversations,
  messages,
  messagesLoading,
  messagesError = false,
  onRetryMessages,
  input,
  handleInputChange,
  streaming,
  streamingMessage,
  handleSend,
  handleClearChat,
  inputRef,
  scrollRef,
  isRecording,
  isProcessing,
  handleVoiceToggle,
  voice,
}: ChatViewProps) {
  const { t } = useLanguage();
  const title = customTitle(conversations?.find((c) => c.id === currentConversationId)?.title) ?? t("chatbot.title");
  const voiceLabel = voice.blocked && voice.notice ? voice.notice : t(isRecording ? "chatbot.voiceStop" : "chatbot.voiceStart");

  return (
    <div className="flex h-full flex-col overflow-hidden bg-linear-to-br from-background via-background to-primary/5">
      <header className="sticky top-0 z-40 shrink-0 border-b border-border/50 bg-card/80 backdrop-blur-xl">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            {isMobile && onShowConversations && (
              <Button
                variant="ghost"
                size="icon"
                className="h-11 w-11 shrink-0"
                onClick={onShowConversations}
                aria-label={t("chatbot.showChats")}
              >
                <ArrowLeft className="h-5 w-5" aria-hidden />
              </Button>
            )}
            <CoachAvatar className="hidden h-10 w-10 shrink-0 sm:flex" iconClassName="h-5 w-5" />
            <div className="min-w-0 space-y-0.5">
              <h1 className="truncate text-lg font-semibold">{title}</h1>
              <ModelChip />
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <CrisisHelp />
            <Button
              variant="ghost"
              size="icon"
              onClick={handleClearChat}
              className="h-10 w-10 hover:bg-destructive/10 hover:text-destructive"
              title={t("chatbot.clear")}
              aria-label={t("chatbot.clear")}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-hidden">
        <ScrollArea className="h-full">
          <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 sm:px-6 lg:px-8">
            {messagesError ? (
              <ErrorState onRetry={onRetryMessages} />
            ) : messagesLoading ? (
              <div className="flex flex-col items-center justify-center gap-3 py-16 text-sm text-muted-foreground">
                <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden />
                <p>{t("chatbot.loadingConversation")}</p>
              </div>
            ) : messages?.length === 0 ? (
              <div className="space-y-4 py-12 text-center">
                <CoachAvatar className="mx-auto h-20 w-20 border-4 shadow-glow" iconClassName="h-10 w-10" />
                <div className="space-y-2">
                  <h2 className="text-2xl font-semibold">{t("chatbot.welcomeFull")}</h2>
                  <p className="mx-auto max-w-md text-muted-foreground">{t("chatbot.welcomeCoach")}</p>
                </div>
              </div>
            ) : (
              <>
                {messages?.map((msg) => (
                  <ChatMessage key={msg.id} role={msg.role} content={msg.content} metadata={msg.metadata} />
                ))}
                {streaming && streamingMessage && <ChatMessage role="assistant" content={streamingMessage} isStreaming />}
                <div ref={scrollRef} />
              </>
            )}
          </div>
        </ScrollArea>
      </div>

      {streaming && !streamingMessage && <TypingIndicator label={t("chatbot.thinking")} />}

      <div className="border-t border-border/50 bg-card/80 backdrop-blur-xl">
        <div className="mx-auto w-full max-w-4xl space-y-3 px-4 py-3 sm:px-6 lg:px-8">
          <QuickActions onAction={handleSend} compact />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex gap-2"
          >
            <textarea
              ref={inputRef}
              value={input}
              onChange={handleInputChange}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (input.trim() && !streaming) handleSend();
                }
              }}
              onInput={(e) => {
                const target = e.target as HTMLTextAreaElement;
                target.style.height = "auto";
                target.style.height = Math.min(target.scrollHeight, 120) + "px";
              }}
              aria-label={t("chatbot.inputLabel")}
              placeholder={t(isRecording ? "chatbot.listening" : isProcessing ? "chatbot.processing" : "chatbot.placeholderCoach")}
              disabled={streaming || isRecording || isProcessing}
              rows={1}
              className="flex min-h-12 w-full flex-1 resize-none overflow-hidden rounded-md border border-primary/20 bg-background/50 px-3 py-3 text-base ring-offset-background transition-colors placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              style={{ maxHeight: "120px" }}
            />
            <Button
              type="button"
              onClick={handleVoiceToggle}
              disabled={streaming || isProcessing || voice.blocked}
              size="icon"
              variant={isRecording ? "destructive" : "outline"}
              className={cn("h-12 w-12 shrink-0", isRecording && "animate-pulse")}
              title={voiceLabel}
              aria-label={voiceLabel}
            >
              {isProcessing ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : isRecording ? <MicOff className="h-5 w-5" aria-hidden /> : <Mic className="h-5 w-5" aria-hidden />}
            </Button>
            <Button
              type="submit"
              disabled={!input.trim() || streaming}
              size="icon"
              className="h-12 w-12 shrink-0 bg-gradient-primary"
              aria-label={t("chatbot.send")}
            >
              {streaming ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Send className="h-5 w-5" aria-hidden />}
            </Button>
          </form>
          {voice.notice && <p className="text-center text-xs text-muted-foreground">{voice.notice}</p>}
        </div>
      </div>
    </div>
  );
});

export default ChatView;

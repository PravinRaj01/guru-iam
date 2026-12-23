// The coach's conversations (#129): the left pane on desktop, the first screen
// on phones. Each row is a button; its menu renames or deletes it.
import { memo, type RefObject } from "react";
import { ErrorState } from "@/components/blocks/ErrorState";
import { MessageSquare, MoreVertical, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useLanguage } from "@/contexts/LanguageContext";
import { dateLocales, fill } from "@guru/shared/i18n";
import { relativeTime } from "@guru/shared/logic/relativeTime";
import { cn } from "@/lib/utils";
import { customTitle } from "@guru/shared/api/chatService";

interface Conversation {
  id: string;
  title: string | null;
  updated_at: string;
}

interface ConversationListProps {
  isMobile: boolean;
  searchQuery: string;
  handleSearchChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  searchInputRef: RefObject<HTMLInputElement>;
  filteredConversations: Conversation[] | undefined;
  currentConversationId: string | null;
  handleSelectConversation: (convId: string) => void;
  handleNewConversation: () => void;
  openRenameDialog: (convId: string, currentTitle: string) => void;
  setConversationToDelete: (convId: string | null) => void;
  setShowDeleteDialog: (show: boolean) => void;
  conversationsCount: number;
  /** The list couldn't be loaded: shows the error with Retry instead (#13). */
  loadError?: boolean;
  onRetry?: () => void;
}

const ConversationList = memo(function ConversationList({
  searchQuery,
  handleSearchChange,
  searchInputRef,
  filteredConversations,
  currentConversationId,
  handleSelectConversation,
  handleNewConversation,
  openRenameDialog,
  setConversationToDelete,
  setShowDeleteDialog,
  conversationsCount,
  loadError = false,
  onRetry,
}: ConversationListProps) {
  const { t, language } = useLanguage();
  const locale = dateLocales[language];

  return (
    <div className="flex h-full flex-col border-r border-border/50 bg-card/95">
      <div className="space-y-3 border-b border-border/50 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{t("chatbot.chats")}</h2>
          <Button variant="outline" size="sm" onClick={handleNewConversation}>
            <Plus className="h-4 w-4" aria-hidden />
            {t("chatbot.newChat")}
          </Button>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={handleSearchChange}
            placeholder={t("chatbot.searchChats")}
            aria-label={t("chatbot.searchChats")}
            className="h-10 bg-muted/50 pl-9"
          />
        </div>
      </div>

      <ScrollArea className="flex-1">
        <ul className="space-y-1 p-2">
          {filteredConversations?.map((conv) => {
            const active = conv.id === currentConversationId;
            const title = customTitle(conv.title) ?? t("chatbot.untitled");
            return (
              <li key={conv.id} className={cn("group flex items-center gap-1 rounded-lg transition-colors", active ? "bg-primary text-primary-foreground" : "hover:bg-muted/50")}>
                <button
                  type="button"
                  onClick={() => handleSelectConversation(conv.id)}
                  aria-current={active ? "true" : undefined}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-3 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full", active ? "bg-primary-foreground/20" : "bg-primary/10 text-primary")}>
                    <MessageSquare className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{title}</span>
                    <span className={cn("block truncate text-xs", active ? "text-primary-foreground/75" : "text-muted-foreground")}>
                      {relativeTime(conv.updated_at, locale)}
                    </span>
                  </span>
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={fill(t("chatbot.chatOptions"), { title })}
                      className={cn("mr-2 h-9 w-9 shrink-0", active ? "text-primary-foreground hover:bg-primary-foreground/20 hover:text-primary-foreground" : "")}
                    >
                      <MoreVertical className="h-4 w-4" aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-40">
                    <DropdownMenuItem onClick={() => openRenameDialog(conv.id, customTitle(conv.title) ?? "")}>
                      <Pencil className="mr-2 h-4 w-4" aria-hidden />
                      {t("chatbot.rename")}
                    </DropdownMenuItem>
                    {conversationsCount > 1 && (
                      <DropdownMenuItem
                        onClick={() => {
                          setConversationToDelete(conv.id);
                          setShowDeleteDialog(true);
                        }}
                        className="text-destructive focus:text-destructive"
                      >
                        <Trash2 className="mr-2 h-4 w-4" aria-hidden />
                        {t("chatbot.delete")}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ul>

        {loadError && <ErrorState onRetry={onRetry} />}

        {!loadError && (!filteredConversations || filteredConversations.length === 0) && (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-sm text-muted-foreground">
            <MessageSquare className="h-8 w-8 opacity-40" aria-hidden />
            <p>{t(searchQuery ? "chatbot.noMatches" : "chatbot.noChats")}</p>
            {!searchQuery && (
              <Button variant="link" onClick={handleNewConversation}>
                {t("chatbot.startFirst")}
              </Button>
            )}
          </div>
        )}
      </ScrollArea>
    </div>
  );
});

export default ConversationList;

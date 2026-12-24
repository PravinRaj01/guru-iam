import { ArrowRight, Bot, User } from "lucide-react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import ReactMarkdown from "react-markdown";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { COACH_DESTINATION_LABELS, coachDestinations, type CoachDestination } from "@guru/shared/logic/coachActions";
import ChatToolIndicator from "./ChatToolIndicator";

/** The pages a coach reply's buttons open (#270). */
const DESTINATION_PATHS: Record<CoachDestination, string> = {
  journal: "/journal",
  goals: "/goals",
  progress: "/progress",
  coping: "/coping",
  check_in: "/check-in",
  achievements: "/achievements",
  health: "/wearables",
  community: "/community",
  reminders: "/settings#reminders",
};

interface ChatMessageProps {
  role: string;
  content: string;
  isStreaming?: boolean;
  compact?: boolean;
  toolsUsed?: string[];
  isThinking?: boolean;
  /** The saved message's metadata: what the coach made, for the buttons under the reply. */
  metadata?: Record<string, unknown> | null;
}

const ChatMessage = ({ role, content, isStreaming, compact = false, toolsUsed, isThinking, metadata }: ChatMessageProps) => {
  const { t } = useLanguage();
  const isUser = role === "user";
  const destinations = isUser ? [] : coachDestinations(metadata);

  return (
    <div className={cn("space-y-1.5 animate-fade-in", compact && "space-y-1")}>
      {/* Tool indicator for AI messages */}
      {!isUser && (toolsUsed?.length || isThinking) && (
        <div className={cn("ml-10", compact && "ml-8")}>
          <ChatToolIndicator toolsUsed={toolsUsed} isThinking={isThinking} compact={compact} />
        </div>
      )}
      
      <div
        className={cn(
          "flex gap-2",
          isUser ? "flex-row-reverse" : "flex-row",
          compact && "gap-1.5"
        )}
      >
      {!isUser && (
        <Avatar className={cn("shrink-0 border border-primary/20", compact ? "h-6 w-6" : "h-8 w-8")}>
          <AvatarFallback className="bg-gradient-primary text-primary-foreground">
            <Bot className={compact ? "h-3 w-3" : "h-4 w-4"} />
          </AvatarFallback>
        </Avatar>
      )}
      <div
        className={cn(
          "rounded-2xl shadow-xs",
          compact ? "px-3 py-1.5 text-xs max-w-[90%]" : "px-4 py-2.5 max-w-[85%]",
          isUser
            ? "bg-gradient-primary text-primary-foreground"
            : "bg-card/80 backdrop-blur-xs border border-primary/10"
        )}
      >
        <div
          className={cn(
            "prose max-w-none",
            compact ? "prose-xs" : "prose-sm",
            isUser ? "prose-invert" : "prose-slate dark:prose-invert"
          )}
        >
          <ReactMarkdown
            components={{
              p: ({ children }) => <p className={compact ? "mb-1 last:mb-0" : "mb-2 last:mb-0"}>{children}</p>,
              ul: ({ children }) => <ul className={compact ? "my-1 ml-3 list-disc" : "my-2 ml-4 list-disc"}>{children}</ul>,
              ol: ({ children }) => <ol className={compact ? "my-1 ml-3 list-decimal" : "my-2 ml-4 list-decimal"}>{children}</ol>,
              li: ({ children }) => <li className="my-1">{children}</li>,
              strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
              h3: ({ children }) => <h3 className={cn("font-semibold", compact ? "text-xs mt-1" : "text-sm mt-2")}>{children}</h3>,
              blockquote: ({ children }) => (
                <blockquote className="border-l-2 border-primary/30 pl-3 my-2 italic opacity-80">
                  {children}
                </blockquote>
              ),
              code: ({ children }) => (
                <code className={cn("bg-background/50 rounded", compact ? "px-1 py-0.5 text-xs" : "px-1.5 py-0.5 text-sm")}>
                  {children}
                </code>
              ),
            }}
          >
            {content}
          </ReactMarkdown>
        </div>
        {isStreaming && (
          <span className="inline-flex gap-1 ml-1">
            <span className={cn("bg-current rounded-full animate-bounce [animation-delay:-0.3s]", compact ? "w-1 h-1" : "w-1.5 h-1.5")} />
            <span className={cn("bg-current rounded-full animate-bounce [animation-delay:-0.15s]", compact ? "w-1 h-1" : "w-1.5 h-1.5")} />
            <span className={cn("bg-current rounded-full animate-bounce", compact ? "w-1 h-1" : "w-1.5 h-1.5")} />
          </span>
        )}
        </div>
      </div>
      {destinations.length > 0 && (
        <div className={cn("flex flex-wrap gap-2", compact ? "ml-8" : "ml-10")}>
          {destinations.map((to) => (
            <Button key={to} asChild variant="outline" size="sm" className={cn("rounded-full", compact && "h-7 px-2.5 text-xs")}>
              <Link to={DESTINATION_PATHS[to]}>
                {t(COACH_DESTINATION_LABELS[to])}
                <ArrowRight className={compact ? "h-3 w-3" : "h-4 w-4"} aria-hidden />
              </Link>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
};

export default ChatMessage;

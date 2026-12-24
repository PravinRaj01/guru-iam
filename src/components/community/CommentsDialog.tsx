import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Ban, Flag, MoreVertical, Send, Trash2, User } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ApiError } from "@/services/apiClient";
import {
  addComment,
  COMMUNITY_POLL_MS,
  deleteComment,
  needsConfirmedEmail,
  listComments,
} from "@guru/shared/api/communityService";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@guru/shared/logic/errors";
import { relativeTime } from "@guru/shared/logic/relativeTime";
import { useLanguage } from "@/contexts/LanguageContext";
import { dateLocales, fill } from "@guru/shared/i18n";
import { useCrisisPause } from "./CrisisPause";
import { useSafetyDialogs } from "./useSafetyDialogs";

interface CommentsDialogProps {
  open: boolean;
  onClose: () => void;
  interactionId: string;
  isAnonymous?: boolean;
}

const CommentsDialog = ({ open, onClose, interactionId, isAnonymous }: CommentsDialogProps) => {
  const [newComment, setNewComment] = useState("");
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const crisis = useCrisisPause();

  // Polled while the dialog is open (replaces the realtime channel).
  const { data: comments = [], refetch } = useQuery({
    queryKey: ["community-comments", interactionId],
    queryFn: () => listComments(interactionId),
    enabled: open,
    refetchInterval: COMMUNITY_POLL_MS,
  });

  // After the user's own change: this list now, and the feed's comment count.
  const refresh = () => {
    refetch();
    queryClient.invalidateQueries({ queryKey: ["community-interactions"] });
  };
  // #289: a reported comment or a blocked writer leaves this list (and a
  // blocked writer's posts leave the feed).
  const safety = useSafetyDialogs(refresh);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim() || loading) return;
    void send();
  };

  const send = async (crisisOk = false) => {
    setLoading(true);
    try {
      // The server moderates the comment and refuses it with a 422, or holds
      // it for the helplines with a 409 (#288).
      await addComment(interactionId, newComment.trim(), crisisOk);

      setNewComment("");
      refresh();
      toast({
        title: t("community.comments.added"),
        description: t("community.comments.addedDesc"),
      });
    } catch (error) {
      if (crisis.pause(error, () => void send(true))) return;
      const refused = error instanceof ApiError && error.status === 422;
      const unconfirmed = needsConfirmedEmail(error);
      toast({
        title: t(unconfirmed ? "community.confirmFirst" : refused ? "community.notAllowed" : "common.error"),
        description: unconfirmed ? t("community.confirmFirstDesc") : errorMessage(error),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    try {
      await deleteComment(commentId);
      refresh();

      toast({
        title: t("community.comments.deleted"),
        description: t("community.comments.deletedDesc"),
      });
    } catch (error) {
      toast({
        title: t("common.error"),
        description: errorMessage(error),
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{fill(t("community.comments.title"), { count: comments.length })}</DialogTitle>
        </DialogHeader>

        <ScrollArea className="flex-1 pr-4">
          <div className="space-y-4">
            {comments.length === 0 ? (
              <p className="text-center text-muted-foreground py-8">
                {t("community.comments.empty")}
              </p>
            ) : (
              comments.map((comment) => (
                <div key={comment.id} className="flex gap-3 p-3 rounded-lg bg-muted/50">
                  <Avatar className="h-8 w-8 shrink-0">
                    <AvatarFallback>
                      <User className="h-4 w-4" />
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">
                        {isAnonymous
                          ? t("community.comments.anonymous")
                          : comment.public_profiles?.pseudonym || t("community.card.member")}
                      </p>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">
                          {relativeTime(comment.created_at, dateLocales[language])}
                        </span>
                        {comment.is_mine ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDelete(comment.id)}
                            className="h-6 w-6 p-0"
                            aria-label={t("community.comments.delete")}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        ) : (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 w-6 p-0"
                                aria-label={t("community.card.commentOptions")}
                              >
                                <MoreVertical className="h-3 w-3" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => safety.report({ commentId: comment.id })}>
                                <Flag className="h-4 w-4 mr-2" />
                                {t("community.report.action")}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => safety.block({ commentId: comment.id })}
                                className="text-destructive"
                              >
                                <Ban className="h-4 w-4 mr-2" />
                                {t("community.block.action")}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                    </div>
                    <p className="text-sm mt-1 wrap-break-word">{comment.content}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </ScrollArea>

        <form onSubmit={handleSubmit} className="flex gap-2 pt-4 border-t">
          <Textarea
            value={newComment}
            onChange={(e) => setNewComment(e.target.value.slice(0, 500))}
            placeholder={t("community.comments.placeholder")}
            className="min-h-[80px] resize-none"
            disabled={loading}
          />
          <Button 
            type="submit" 
            disabled={!newComment.trim() || loading}
            className="self-end"
            aria-label={t("community.comments.send")}
          >
            <Send className="h-4 w-4" />
          </Button>
        </form>
        <p className="text-xs text-muted-foreground text-right">
          {newComment.length}/500
        </p>
        {crisis.dialog}
        {safety.dialogs}
      </DialogContent>
    </Dialog>
  );
};

export default CommentsDialog;

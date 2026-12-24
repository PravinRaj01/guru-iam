import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Award, Ban, Edit2, Flag, Heart, MessageCircle, MoreVertical, Target, Trash2, User } from "lucide-react";
import { deletePost, lovePost, unlovePost } from "@guru/shared/api/communityService";
import { useToast } from "@/hooks/use-toast";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import CommentsDialog from "./CommentsDialog";
import EditMilestoneDialog from "./EditMilestoneDialog";
import { useSafetyDialogs } from "./useSafetyDialogs";
import { errorMessage } from "@guru/shared/logic/errors";
import { relativeTime } from "@guru/shared/logic/relativeTime";
import { useLanguage } from "@/contexts/LanguageContext";
import { dateLocales, fill } from "@guru/shared/i18n";
import { daysInPost } from "@guru/shared/logic/milestones";

interface MilestoneCardProps {
  interactionId: string;
  pseudonym?: string;
  milestone: string;
  /** A finished goal gets its own badge and icon (#185). */
  kind?: "milestone" | "goal";
  message?: string;
  createdAt: string;
  isAnonymous: boolean;
  userLevel?: number;
  userXp?: number;
  loveCount: number;
  commentCount: number;
  lovedByMe: boolean;
  isMine: boolean;
}

const MilestoneCard = ({ 
  interactionId,
  pseudonym, 
  milestone, 
  kind = "milestone",
  message, 
  createdAt, 
  isAnonymous,
  userLevel,
  userXp,
  loveCount,
  commentCount,
  lovedByMe,
  isMine,
}: MilestoneCardProps) => {
  const [loading, setLoading] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showDeleteAlert, setShowDeleteAlert] = useState(false);
  const { toast } = useToast();
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  // Counts, loves and ownership come with the feed, which polls; after the
  // user's own change, refresh it now instead of waiting for the next poll.
  const refreshFeed = () => queryClient.invalidateQueries({ queryKey: ["community-interactions"] });
  // #289: a reported post or a blocked writer leaves this member's feed.
  const safety = useSafetyDialogs(refreshFeed);

  const days = daysInPost(milestone);
  
  // Determine milestone badge
  // Each tier tints the badge with a chart colour; the label stays in the text
  // colour, so it reads in both themes and never relies on the hue alone.
  const getMilestoneBadge = (days: number) => {
    const tier = (n: number) => fill(t("community.badge.days"), { days: n });
    if (days >= 365) return { text: t("community.badge.year"), color: "bg-chart-5/15 text-foreground border-chart-5/40" };
    if (days >= 180) return { text: t("community.badge.sixMonths"), color: "bg-chart-4/15 text-foreground border-chart-4/40" };
    if (days >= 90) return { text: tier(90), color: "bg-chart-3/15 text-foreground border-chart-3/40" };
    if (days >= 30) return { text: tier(30), color: "bg-chart-2/15 text-foreground border-chart-2/40" };
    if (days >= 7) return { text: tier(7), color: "bg-chart-1/15 text-foreground border-chart-1/40" };
    return { text: t("community.badge.new"), color: "bg-primary/10 text-primary border-primary/20" };
  };

  const badge =
    kind === "goal"
      ? { text: t("community.badge.goal"), color: "bg-accent text-foreground border-brand/40" }
      : getMilestoneBadge(days);
  const KindIcon = kind === "goal" ? Target : Award;

  // Avatar color for anonymous users: picked from the post id, so it stays
  // the same when the polled feed re-renders the card.
  const getAvatarColor = () => {
    const colors = ["bg-chart-1/20", "bg-chart-2/20", "bg-chart-3/20", "bg-chart-4/20", "bg-chart-5/20"];
    const hash = [...interactionId].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
    return colors[hash % colors.length];
  };

  const avatarColor = getAvatarColor();

  const handleLove = async () => {
    if (loading) return;
    
    setLoading(true);
    try {
      if (lovedByMe) {
        await unlovePost(interactionId);
      } else {
        await lovePost(interactionId);

        toast({
          title: t("community.card.loved"),
          description: t("community.card.lovedDesc"),
        });
      }
    } catch (error) {
      toast({
        title: t("common.error"),
        description: errorMessage(error),
        variant: "destructive",
      });
    } finally {
      await refreshFeed();
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    try {
      await deletePost(interactionId);
      refreshFeed();

      toast({
        title: t("community.card.deleted"),
        description: t("community.card.deletedDesc"),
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
    <>
      <Card className="bg-card/50 backdrop-blur-lg border-primary/20 animate-fade-in hover:shadow-soft transition-all">
        <CardHeader>
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-3 flex-1">
              <Avatar className={`h-10 w-10 ${isAnonymous ? avatarColor : 'bg-muted'}`}>
                <AvatarFallback className={isAnonymous ? avatarColor : 'bg-muted'}>
                  <User className="h-5 w-5" />
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-sm">
                    {isAnonymous ? t("community.card.anonymous") : (pseudonym || t("community.card.member"))}
                  </p>
                  {!isAnonymous && userLevel && (
                    <Badge variant="outline" className="text-xs">
                      {fill(t("community.card.level"), { level: userLevel })}
                    </Badge>
                  )}
                  <Badge className={`text-xs ${badge.color} border`}>
                    {badge.text}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {relativeTime(createdAt, dateLocales[language])}
                </p>
              </div>
            </div>
            
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label={t("community.card.options")}>
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {isMine ? (
                  <>
                    <DropdownMenuItem onClick={() => setShowEdit(true)}>
                      <Edit2 className="h-4 w-4 mr-2" />
                      {t("common.edit")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setShowDeleteAlert(true)} className="text-destructive">
                      <Trash2 className="h-4 w-4 mr-2" />
                      {t("common.delete")}
                    </DropdownMenuItem>
                  </>
                ) : (
                  <>
                    <DropdownMenuItem onClick={() => safety.report({ postId: interactionId })}>
                      <Flag className="h-4 w-4 mr-2" />
                      {t("community.report.action")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => safety.block({ postId: interactionId })}
                      className="text-destructive"
                    >
                      <Ban className="h-4 w-4 mr-2" />
                      {t("community.block.action")}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </CardHeader>
      <CardContent className="space-y-4">
        <div className="p-4 border-l-4 border-primary bg-primary/5 rounded-r-lg space-y-2">
          <div className="flex items-start gap-2">
            <KindIcon className="h-5 w-5 text-primary mt-0.5 shrink-0" aria-hidden />
            <div className="flex-1">
              <p className="font-semibold text-lg text-primary">
                {milestone}
              </p>
              {message && (
                <p className="text-sm text-muted-foreground italic mt-2">
                  "{message}"
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Reaction buttons */}
        <div className="flex items-center gap-2 pt-2 border-t border-border/50">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleLove}
            disabled={loading}
            className={`gap-1.5 ${lovedByMe ? "bg-destructive/10 text-destructive" : ""}`}
          >
            <Heart className={`h-4 w-4 ${lovedByMe ? "fill-current" : ""}`} />
            <span className="text-xs">{loveCount > 0 ? loveCount : t("community.card.love")}</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowComments(true)}
            className="gap-1.5"
          >
            <MessageCircle className="h-4 w-4" />
            <span className="text-xs">{commentCount > 0 ? commentCount : t("community.card.comment")}</span>
          </Button>
        </div>
      </CardContent>
    </Card>

    <CommentsDialog
      open={showComments}
      onClose={() => setShowComments(false)}
      interactionId={interactionId}
      isAnonymous={isAnonymous}
    />

    <EditMilestoneDialog
      open={showEdit}
      onClose={() => setShowEdit(false)}
      interactionId={interactionId}
      currentMessage={milestone}
      onUpdated={refreshFeed}
    />

    {safety.dialogs}

    <AlertDialog open={showDeleteAlert} onOpenChange={setShowDeleteAlert}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("community.card.deleteTitle")}</AlertDialogTitle>
          <AlertDialogDescription>{t("community.card.deleteDesc")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={handleDelete} className="bg-destructive">
            {t("common.delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>
  );
};

export default MilestoneCard;

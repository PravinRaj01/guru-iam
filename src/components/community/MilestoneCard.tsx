import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Award, User, Heart, MessageCircle, MoreVertical, Edit2, Trash2 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { deletePost, lovePost, unlovePost } from "@/services/communityService";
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
import { errorMessage } from "@/lib/errors";

interface MilestoneCardProps {
  interactionId: string;
  pseudonym?: string;
  milestone: string;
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
  const queryClient = useQueryClient();
  // Counts, loves and ownership come with the feed, which polls; after the
  // user's own change, refresh it now instead of waiting for the next poll.
  const refreshFeed = () => queryClient.invalidateQueries({ queryKey: ["community-interactions"] });

  // Extract days from milestone message
  const daysMatch = milestone.match(/(\d+)\s+days?/i);
  const days = daysMatch ? parseInt(daysMatch[1]) : 0;
  
  // Determine milestone badge
  // Each tier tints the badge with a chart colour; the label stays in the text
  // colour, so it reads in both themes and never relies on the hue alone.
  const getMilestoneBadge = (days: number) => {
    if (days >= 365) return { text: "1 Year+", color: "bg-chart-5/15 text-foreground border-chart-5/40" };
    if (days >= 180) return { text: "6 Months", color: "bg-chart-4/15 text-foreground border-chart-4/40" };
    if (days >= 90) return { text: "90 Days", color: "bg-chart-3/15 text-foreground border-chart-3/40" };
    if (days >= 30) return { text: "30 Days", color: "bg-chart-2/15 text-foreground border-chart-2/40" };
    if (days >= 7) return { text: "7 Days", color: "bg-chart-1/15 text-foreground border-chart-1/40" };
    return { text: "New", color: "bg-primary/10 text-primary border-primary/20" };
  };

  const badge = getMilestoneBadge(days);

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
          title: "❤️ Loved!",
          description: "Your support means a lot",
        });
      }
    } catch (error) {
      toast({
        title: "Error",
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
        title: "Post deleted",
        description: "Your milestone has been removed",
      });
    } catch (error) {
      toast({
        title: "Error",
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
                    {isAnonymous ? "Anonymous Warrior" : (pseudonym || "Community Member")}
                  </p>
                  {!isAnonymous && userLevel && (
                    <Badge variant="outline" className="text-xs">
                      Lvl {userLevel}
                    </Badge>
                  )}
                  <Badge className={`text-xs ${badge.color} border`}>
                    {badge.text}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {formatDistanceToNow(new Date(createdAt), { addSuffix: true })}
                </p>
              </div>
            </div>
            
            {isMine && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => setShowEdit(true)}>
                    <Edit2 className="h-4 w-4 mr-2" />
                    Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem 
                    onClick={() => setShowDeleteAlert(true)}
                    className="text-destructive"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </CardHeader>
      <CardContent className="space-y-4">
        <div className="p-4 border-l-4 border-primary bg-primary/5 rounded-r-lg space-y-2">
          <div className="flex items-start gap-2">
            <Award className="h-5 w-5 text-primary mt-0.5 shrink-0" />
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
            <span className="text-xs">{loveCount > 0 ? loveCount : "Love"}</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowComments(true)}
            className="gap-1.5"
          >
            <MessageCircle className="h-4 w-4" />
            <span className="text-xs">{commentCount > 0 ? commentCount : "Comment"}</span>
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

    <AlertDialog open={showDeleteAlert} onOpenChange={setShowDeleteAlert}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete Milestone</AlertDialogTitle>
          <AlertDialogDescription>
            Are you sure you want to delete this milestone? This action cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={handleDelete} className="bg-destructive">
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>
  );
};

export default MilestoneCard;

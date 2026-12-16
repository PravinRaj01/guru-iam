import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Users, ArrowRight, Award } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { listPosts } from "@/services/communityService";
import { formatDistanceToNow } from "date-fns";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "@/contexts/LanguageContext";

const RecentCommunityCard = () => {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const { data: recentMilestones } = useQuery({
    queryKey: ["recent-community"],
    queryFn: async () => {
      return listPosts({ type: "milestone", limit: 3 });
    },
  });

  if (!recentMilestones || recentMilestones.length === 0) {
    return null;
  }

  return (
    <Card className="bg-card/50 backdrop-blur-lg overflow-hidden">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 min-w-0 flex-1">
            <Users className="h-5 w-5 text-primary shrink-0" />
            <span className="truncate">{t("communityCard.title")}</span>
          </CardTitle>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate("/community")}
            className="text-primary shrink-0 gap-1"
          >
            <span className="hidden sm:inline">{t("communityCard.viewAll")}</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {recentMilestones.map((milestone: any) => (
          <div
            key={milestone.id}
            className="flex items-start gap-3 p-3 bg-muted/30 rounded-lg overflow-hidden"
          >
            <div className="p-2 bg-primary/10 rounded-full shrink-0">
              <Award className="h-4 w-4 text-primary" />
            </div>
            <div className="flex-1 min-w-0 overflow-hidden">
              <p className="text-sm font-medium truncate">
                {milestone.anonymous ? t("communityCard.anonymous") : (milestone.public_profiles?.pseudonym || t("communityCard.member"))}
              </p>
              <p className="text-xs text-muted-foreground line-clamp-2 break-words">
                {milestone.message}
              </p>
              <p className="text-xs text-muted-foreground mt-1 truncate">
                {formatDistanceToNow(new Date(milestone.created_at), { addSuffix: true })}
              </p>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
};

export default RecentCommunityCard;
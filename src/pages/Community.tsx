import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { SegmentedIndicator } from "@/components/blocks/SegmentedIndicator";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { segmentedItem, segmentedList } from "@/lib/segmented";
import { cn } from "@/lib/utils";
import { Plus, RefreshCw, TrendingUp, Clock, User, Info } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { COMMUNITY_POLL_MS, listPosts, sendHeartbeat } from "@/services/communityService";
import { auth } from "@/services/authService";
import { getMyProfile } from "@/services/profileService";
import { differenceInDays } from "date-fns";
import MilestoneCard from "@/components/community/MilestoneCard";
import ShareMilestoneDialog from "@/components/community/ShareMilestoneDialog";
import CommunityStatsDialog from "@/components/community/CommunityStatsDialog";
import { PageHeader } from "@/components/layout/PageHeader";
import { useLanguage } from "@/contexts/LanguageContext";

const Community = () => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [statsDialogOpen, setStatsDialogOpen] = useState(false);
  const [daysSober, setDaysSober] = useState(0);
  const [activeTab, setActiveTab] = useState("latest");
  const tabsRef = useRef<HTMLDivElement>(null);
  const [popularFilter, setPopularFilter] = useState<"likes" | "comments">("likes");

  const { data: profile } = useQuery({
    queryKey: ["profile-community"],
    queryFn: async () => {
      const { data: { user } } = await auth.getUser();
      if (!user) return null;

      const data = await getMyProfile().catch(() => null);
      return data;
    },
  });

  useEffect(() => {
    if (profile?.sobriety_start_date) {
      const days = differenceInDays(new Date(), new Date(profile.sobriety_start_date));
      setDaysSober(days);
    }
  }, [profile]);

  const { data: interactions, refetch } = useQuery({
    queryKey: ["community-interactions", activeTab, popularFilter],
    queryFn: async () => {
      const options: Parameters<typeof listPosts>[0] = { type: "milestone", limit: 20 };
      if (activeTab === "my-posts") {
        options.mine = true;
      } else if (activeTab === "week") {
        const weekAgo = new Date();
        weekAgo.setDate(weekAgo.getDate() - 7);
        options.since = weekAgo.toISOString();
      } else if (activeTab === "most-supported") {
        options.sort = popularFilter === "likes" ? "loves" : "comments";
      }
      return listPosts(options);
    },
    // Replaces the old realtime feed: new posts, loves and comments from others
    // show up within one interval. React Query pauses it in background tabs
    // and refetches when the tab regains focus.
    refetchInterval: COMMUNITY_POLL_MS,
  });

  // "Online now" in the stats counts members seen in the last five minutes.
  useEffect(() => {
    const beat = () => {
      if (document.visibilityState === "visible") sendHeartbeat().catch(() => undefined);
    };
    beat();
    const timer = setInterval(beat, 60_000);
    document.addEventListener("visibilitychange", beat);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", beat);
    };
  }, []);

  return (
    <div className="flex-1 min-h-full">
      <PageHeader 
        title={t("community.title")}
        subtitle={t("hint.community")}
        actions={
          <div className="flex gap-2 flex-wrap shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setStatsDialogOpen(true)}
            >
              <Info className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">{t("community.stats")}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => refetch()}
            >
              <RefreshCw className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">{t("community.refresh")}</span>
            </Button>
            <Button
              onClick={() => setShareDialogOpen(true)}
              className="bg-gradient-primary"
              size="sm"
            >
              <Plus className="h-4 w-4 mr-2" />
              <span className="hidden sm:inline">{t("community.share")}</span>
              <span className="sm:hidden">{t("community.new")}</span>
            </Button>
          </div>
        }
      />

      <div className="container mx-auto px-4 py-8 max-w-4xl animate-fade-in">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList ref={tabsRef} className={cn(segmentedList, "h-auto grid-cols-4")}>
            <SegmentedIndicator listRef={tabsRef} active={activeTab} />
            <TabsTrigger value="latest" className={segmentedItem}>
              <Clock className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{t("community.latest")}</span>
            </TabsTrigger>
            <TabsTrigger value="most-supported" className={segmentedItem}>
              <TrendingUp className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{t("community.popular")}</span>
            </TabsTrigger>
            <TabsTrigger value="week" className={segmentedItem}>
              <RefreshCw className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{t("community.week")}</span>
            </TabsTrigger>
            <TabsTrigger value="my-posts" className={segmentedItem}>
              <User className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{t("community.mine")}</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="latest" className="space-y-4">
            {!interactions || interactions.length === 0 ? (
              <Card className="text-center py-16 bg-card/50 backdrop-blur-lg">
                <div className="max-w-md mx-auto">
                  <User className="h-16 w-16 mx-auto mb-4 text-muted-foreground" />
                  <h3 className="text-xl font-semibold mb-2">{t("community.noMilestones")}</h3>
                  <p className="text-muted-foreground mb-6">
                    {t("community.beFirst")}
                  </p>
                  <Button
                    onClick={() => setShareDialogOpen(true)}
                    className="bg-gradient-primary"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    {t("community.shareMilestone")}
                  </Button>
                </div>
              </Card>
            ) : (
              interactions.map((interaction) => (
                <MilestoneCard
                  key={interaction.id}
                  interactionId={interaction.id}
                  pseudonym={interaction.public_profiles?.pseudonym}
                  milestone={interaction.message}
                  createdAt={interaction.created_at}
                  isAnonymous={interaction.anonymous}
                  userLevel={interaction.public_profiles?.level}
                  userXp={interaction.public_profiles?.xp}
                  loveCount={interaction.love_count}
                  commentCount={interaction.comment_count}
                  lovedByMe={interaction.loved_by_me}
                  isMine={interaction.is_mine}
                />
              ))
            )}
          </TabsContent>

          <TabsContent value="most-supported" className="space-y-4">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Button
                  variant={popularFilter === "likes" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setPopularFilter("likes")}
                >
                  {t("community.mostLiked")}
                </Button>
                <Button
                  variant={popularFilter === "comments" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setPopularFilter("comments")}
                >
                  {t("community.mostCommented")}
                </Button>
              </div>
            </div>
            {!interactions || interactions.length === 0 ? (
              <Card className="text-center py-16 bg-card/50 backdrop-blur-lg">
                <div className="max-w-md mx-auto">
                  <TrendingUp className="h-16 w-16 mx-auto mb-4 text-muted-foreground" />
                  <h3 className="text-xl font-semibold mb-2">{t("community.noPopular")}</h3>
                  <p className="text-muted-foreground mb-6">
                    {t("community.startSupporting")}
                  </p>
                </div>
              </Card>
            ) : (
              interactions.map((interaction) => (
                <MilestoneCard
                  key={interaction.id}
                  interactionId={interaction.id}
                  pseudonym={interaction.public_profiles?.pseudonym}
                  milestone={interaction.message}
                  createdAt={interaction.created_at}
                  isAnonymous={interaction.anonymous}
                  userLevel={interaction.public_profiles?.level}
                  userXp={interaction.public_profiles?.xp}
                  loveCount={interaction.love_count}
                  commentCount={interaction.comment_count}
                  lovedByMe={interaction.loved_by_me}
                  isMine={interaction.is_mine}
                />
              ))
            )}
          </TabsContent>

          <TabsContent value="week" className="space-y-4">
            {!interactions || interactions.length === 0 ? (
              <Card className="text-center py-16 bg-card/50 backdrop-blur-lg">
                <div className="max-w-md mx-auto">
                  <RefreshCw className="h-16 w-16 mx-auto mb-4 text-muted-foreground" />
                  <h3 className="text-xl font-semibold mb-2">{t("community.noMilestonesWeek")}</h3>
                  <p className="text-muted-foreground mb-6">
                    {t("community.beFirstWeek")}
                  </p>
                  <Button
                    onClick={() => setShareDialogOpen(true)}
                    className="bg-gradient-primary"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    {t("community.shareMilestone")}
                  </Button>
                </div>
              </Card>
            ) : (
              interactions.map((interaction) => (
                <MilestoneCard
                  key={interaction.id}
                  interactionId={interaction.id}
                  pseudonym={interaction.public_profiles?.pseudonym}
                  milestone={interaction.message}
                  createdAt={interaction.created_at}
                  isAnonymous={interaction.anonymous}
                  userLevel={interaction.public_profiles?.level}
                  userXp={interaction.public_profiles?.xp}
                  loveCount={interaction.love_count}
                  commentCount={interaction.comment_count}
                  lovedByMe={interaction.loved_by_me}
                  isMine={interaction.is_mine}
                />
              ))
            )}
          </TabsContent>

          <TabsContent value="my-posts" className="space-y-4">
            {!interactions || interactions.length === 0 ? (
              <Card className="text-center py-16 bg-card/50 backdrop-blur-lg">
                <div className="max-w-md mx-auto">
                  <User className="h-16 w-16 mx-auto mb-4 text-muted-foreground" />
                  <h3 className="text-xl font-semibold mb-2">{t("community.noShared")}</h3>
                  <p className="text-muted-foreground mb-6">
                    {t("community.shareProgress")}
                  </p>
                  <Button
                    onClick={() => setShareDialogOpen(true)}
                    className="bg-gradient-primary"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    {t("community.shareFirst")}
                  </Button>
                </div>
              </Card>
            ) : (
              interactions.map((interaction) => (
                <MilestoneCard
                  key={interaction.id}
                  interactionId={interaction.id}
                  pseudonym={interaction.public_profiles?.pseudonym}
                  milestone={interaction.message}
                  createdAt={interaction.created_at}
                  isAnonymous={interaction.anonymous}
                  userLevel={interaction.public_profiles?.level}
                  userXp={interaction.public_profiles?.xp}
                  loveCount={interaction.love_count}
                  commentCount={interaction.comment_count}
                  lovedByMe={interaction.loved_by_me}
                  isMine={interaction.is_mine}
                />
              ))
            )}
          </TabsContent>
        </Tabs>
      </div>

      <ShareMilestoneDialog
        open={shareDialogOpen}
        onClose={() => setShareDialogOpen(false)}
        daysSober={daysSober}
        onShared={refetch}
      />

      <CommunityStatsDialog
        open={statsDialogOpen}
        onClose={() => setStatsDialogOpen(false)}
      />
    </div>
  );
};

export default Community;

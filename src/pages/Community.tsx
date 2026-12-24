// Community (#129): share a milestone from the header, this week's numbers as
// a slim row, then the feed in four tabs, each with an empty state that says
// what fills it.
import { useEffect, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { differenceInDays } from "date-fns";
import {
  ArrowUp,
  Award,
  Clock,
  Heart,
  Loader2,
  MessageCircle,
  Plus,
  RefreshCw,
  TrendingUp,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";
import { EmptyState, type BlockAction } from "@/components/blocks/EmptyState";
import { ErrorState } from "@/components/blocks/ErrorState";
import { CardSkeleton } from "@/components/blocks/PageLoading";
import { SegmentedIndicator } from "@/components/blocks/SegmentedIndicator";
import CommentsDialog from "@/components/community/CommentsDialog";
import MilestoneCard from "@/components/community/MilestoneCard";
import ShareMilestoneDialog from "@/components/community/ShareMilestoneDialog";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { dateLocales, fill, type TranslationKey } from "@guru/shared/i18n";
import { segmentedItem, segmentedList } from "@/lib/segmented";
import { cn } from "@/lib/utils";
import {
  CELEBRATIONS,
  COMMUNITY_POLL_MS,
  countNewPosts,
  FEED_PAGE_SIZE,
  feedPosts,
  getCommunityStats,
  HEARTBEAT_MS,
  listPosts,
  newestPostTime,
  nextFeedPage,
  sendHeartbeat,
} from "@guru/shared/api/communityService";
import { getMyProfile } from "@guru/shared/api/profileService";

type Tab = "latest" | "most-supported" | "week" | "my-posts";

const TABS: { id: Tab; icon: LucideIcon; label: TranslationKey }[] = [
  { id: "latest", icon: Clock, label: "community.latest" },
  { id: "most-supported", icon: TrendingUp, label: "community.popular" },
  { id: "week", icon: RefreshCw, label: "community.week" },
  { id: "my-posts", icon: User, label: "community.mine" },
];

/** Each tab's empty state: what's missing and what fills it. */
const EMPTY: Record<Tab, { icon: LucideIcon; title: TranslationKey; description: TranslationKey }> = {
  latest: { icon: Users, title: "community.noMilestones", description: "community.beFirst" },
  "most-supported": { icon: TrendingUp, title: "community.noPopular", description: "community.startSupporting" },
  week: { icon: RefreshCw, title: "community.noMilestonesWeek", description: "community.beFirstWeek" },
  "my-posts": { icon: User, title: "community.noShared", description: "community.shareProgress" },
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const Community = () => {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  // A comment or love notification opens its post's comments (#292):
  // /community?post=<id>, with &anonymous=1 to keep commenters' names hidden.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedPost = searchParams.get("post");
  const closeLinkedPost = () =>
    setSearchParams(
      (params) => {
        params.delete("post");
        params.delete("anonymous");
        return params;
      },
      { replace: true },
    );
  const [shareOpen, setShareOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("latest");
  const [popularBy, setPopularBy] = useState<"likes" | "comments">("likes");
  const numberFormat = new Intl.NumberFormat(dateLocales[language]);

  const { data: profile } = useQuery({ queryKey: ["profile", user?.id], queryFn: getMyProfile, enabled: !!user?.id });
  const daysSober = profile?.sobriety_start_date ? differenceInDays(new Date(), new Date(profile.sobriety_start_date)) : 0;

  // Pages of 20, "Show older posts" for the next (#290). The feed isn't polled
  // any more (#291): it reloads when the tab regains focus, after the
  // member's own changes, and from the "new posts" button below.
  const feed = useInfiniteQuery({
    queryKey: ["community-interactions", activeTab, popularBy],
    queryFn: ({ pageParam }) => {
      const options: Parameters<typeof listPosts>[0] = { type: CELEBRATIONS, limit: FEED_PAGE_SIZE, after: pageParam };
      if (activeTab === "my-posts") options.mine = true;
      if (activeTab === "week") options.since = new Date(Date.now() - WEEK_MS).toISOString();
      if (activeTab === "most-supported") options.sort = popularBy === "likes" ? "loves" : "comments";
      return listPosts(options);
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextFeedPage,
  });
  const posts = feedPosts(feed.data?.pages);

  // The newest-first tabs ask every interval how many posts are newer than the
  // top one: one cheap count instead of reloading the feed. Paused in
  // background tabs.
  const newest = newestPostTime(posts);
  const watchesNew = activeTab === "latest" || activeTab === "week";
  const { data: newCount = 0 } = useQuery({
    queryKey: ["community-new", newest],
    queryFn: () => countNewPosts({ since: newest!, type: CELEBRATIONS }),
    enabled: watchesNew && !!newest,
    refetchInterval: COMMUNITY_POLL_MS,
  });
  const showNew = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    void feed.refetch();
  };

  const { data: stats } = useQuery({
    queryKey: ["community-stats"],
    queryFn: getCommunityStats,
    refetchInterval: COMMUNITY_POLL_MS * 2,
  });

  // "Online now" counts members seen in the last five minutes.
  useEffect(() => {
    const beat = () => {
      if (document.visibilityState === "visible") sendHeartbeat().catch(() => undefined);
    };
    beat();
    const timer = setInterval(beat, HEARTBEAT_MS);
    document.addEventListener("visibilitychange", beat);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", beat);
    };
  }, []);

  const openShare = () => setShareOpen(true);
  const emptyAction: Record<Tab, BlockAction> = {
    latest: { label: t("community.shareCta"), onClick: openShare },
    week: { label: t("community.shareCta"), onClick: openShare },
    "my-posts": { label: t("community.shareFirst"), onClick: openShare },
    "most-supported": { label: t("community.seeLatest"), onClick: () => setActiveTab("latest") },
  };

  const figures: { icon: LucideIcon; ink: string; value?: number; label: TranslationKey }[] = [
    { icon: Users, ink: "text-brand", value: stats?.total_members, label: "community.stat.members" },
    { icon: Award, ink: "text-warning-strong", value: stats?.milestones_this_week, label: "community.stat.milestones" },
    { icon: Heart, ink: "text-chart-2", value: stats?.loves_this_week, label: "community.stat.loves" },
    { icon: MessageCircle, ink: "text-chart-3", value: stats?.comments_this_week, label: "community.stat.comments" },
  ];

  const empty = EMPTY[activeTab];

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PageHeader
        title={t("community.title")}
        subtitle={t("hint.community")}
        actions={
          <Button onClick={openShare} size="sm" className="bg-gradient-primary" aria-label={t("community.shareCta")}>
            <Plus className="h-4 w-4" aria-hidden />
            {/* Short on phones so a long translation doesn't squeeze the title. */}
            <span className="sm:hidden">{t("community.shareShort")}</span>
            <span className="hidden sm:inline">{t("community.shareCta")}</span>
          </Button>
        }
      />

      <div className="mx-auto w-full max-w-4xl space-y-4 px-4 pb-6 pt-4">
        <section aria-label={t("community.statsLabel")} className="rounded-lg border bg-card px-4 py-3 shadow-soft">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
            {figures.map(({ icon: Icon, ink, value, label }) => (
              <div key={label} className="flex min-w-0 items-center gap-2.5">
                <Icon className={cn("h-4 w-4 shrink-0", ink)} aria-hidden />
                <div className="flex min-w-0 flex-col-reverse">
                  <dt className="text-xs text-muted-foreground">{t(label)}</dt>
                  <dd className="text-lg font-semibold leading-tight tabular-nums">
                    {value === undefined ? "–" : numberFormat.format(value)}
                  </dd>
                </div>
              </div>
            ))}
          </dl>
          {!!stats?.online_members && (
            <p className="mt-3 flex items-center gap-2 border-t pt-2 text-xs text-muted-foreground">
              <span className="h-2 w-2 rounded-full bg-success motion-safe:animate-pulse" aria-hidden />
              {fill(t("community.stat.online"), { count: numberFormat.format(stats.online_members) })}
            </p>
          )}
        </section>

        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as Tab)} className="space-y-4">
          <TabsList className={cn(segmentedList, "h-auto grid-cols-4")}>
            <SegmentedIndicator active={activeTab} />
            {TABS.map(({ id, icon: Icon, label }) => (
              <TabsTrigger key={id} value={id} className={segmentedItem}>
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                <span className="min-w-0 break-words">{t(label)}</span>
              </TabsTrigger>
            ))}
          </TabsList>

          {/* One panel: the tabs share the feed, only its query changes. */}
          <TabsContent value={activeTab} className="mt-0 space-y-4">
            {activeTab === "most-supported" && (
              <div role="group" aria-label={t("community.sortBy")} className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground" aria-hidden>
                  {t("community.sortBy")}
                </span>
                {(["likes", "comments"] as const).map((by) => (
                  <Button
                    key={by}
                    size="sm"
                    variant={popularBy === by ? "default" : "outline"}
                    aria-pressed={popularBy === by}
                    onClick={() => setPopularBy(by)}
                  >
                    {t(by === "likes" ? "community.mostLiked" : "community.mostCommented")}
                  </Button>
                ))}
              </div>
            )}

            {watchesNew && newCount > 0 && !feed.isFetching && (
              <div className="sticky top-2 z-10 flex justify-center">
                <Button size="sm" onClick={showNew} className="rounded-full shadow-soft" aria-live="polite">
                  <ArrowUp className="h-4 w-4" aria-hidden />
                  {newCount === 1
                    ? t("community.newPost")
                    : fill(t("community.newPosts"), { count: numberFormat.format(newCount) })}
                </Button>
              </div>
            )}

            {feed.isLoading ? (
              <>
                <CardSkeleton lines={3} />
                <CardSkeleton lines={3} />
              </>
            ) : feed.isError && posts.length === 0 ? (
              <ErrorState onRetry={() => feed.refetch()} retrying={feed.isFetching} />
            ) : posts.length === 0 ? (
              <div className="rounded-lg border bg-card shadow-soft">
                <EmptyState
                  icon={empty.icon}
                  title={t(empty.title)}
                  description={t(empty.description)}
                  action={emptyAction[activeTab]}
                  className="py-12"
                />
              </div>
            ) : (
              <>
                {posts.map((post) => (
                  <MilestoneCard
                    key={post.id}
                    interactionId={post.id}
                    pseudonym={post.public_profiles?.pseudonym}
                    milestone={post.message}
                    kind={post.type === "goal_completed" ? "goal" : "milestone"}
                    createdAt={post.created_at}
                    isAnonymous={post.anonymous}
                    userLevel={post.public_profiles?.level}
                    userXp={post.public_profiles?.xp}
                    loveCount={post.love_count}
                    commentCount={post.comment_count}
                    lovedByMe={post.loved_by_me}
                    isMine={post.is_mine}
                  />
                ))}
                {feed.hasNextPage ? (
                  <div className="flex justify-center">
                    <Button variant="outline" onClick={() => void feed.fetchNextPage()} disabled={feed.isFetchingNextPage}>
                      {feed.isFetchingNextPage && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                      {t("community.loadMore")}
                    </Button>
                  </div>
                ) : (
                  posts.length > FEED_PAGE_SIZE && (
                    <p className="text-center text-sm text-muted-foreground">{t("community.endOfFeed")}</p>
                  )
                )}
              </>
            )}
          </TabsContent>
        </Tabs>
      </div>

      <ShareMilestoneDialog open={shareOpen} onClose={() => setShareOpen(false)} daysSober={daysSober} onShared={() => feed.refetch()} />
      {linkedPost && (
        <CommentsDialog
          open
          onClose={closeLinkedPost}
          interactionId={linkedPost}
          isAnonymous={searchParams.get("anonymous") === "1"}
        />
      )}
    </div>
  );
};

export default Community;

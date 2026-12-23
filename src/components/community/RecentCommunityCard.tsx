// The three latest milestones and finished goals members shared, on the
// Dashboard (#126, #185).
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { ArrowRight, Award, Target, Users } from "lucide-react";
import { EmptyState } from "@/components/blocks/EmptyState";
import { ErrorState } from "@/components/blocks/ErrorState";
import { ListSkeleton } from "@/components/blocks/PageLoading";
import { Section } from "@/components/blocks/Section";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { CELEBRATIONS, listPosts } from "@guru/shared/api/communityService";

const RecentCommunityCard = ({ className }: { className?: string }) => {
  const { t } = useLanguage();
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["recent-community"],
    queryFn: () => listPosts({ type: CELEBRATIONS, limit: 3 }),
  });

  return (
    <Section
      title={t("communityCard.title")}
      description={t("dashboard.community.hint")}
      className={className}
      actions={
        <Button asChild variant="ghost" size="sm" className="min-h-11 gap-1 text-brand">
          <Link to="/community">
            {t("communityCard.viewAll")}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </Button>
      }
    >
      {isLoading ? (
        <ListSkeleton rows={3} />
      ) : isError ? (
        <ErrorState onRetry={() => refetch()} retrying={isFetching} className="py-4" />
      ) : !data || data.length === 0 ? (
        <EmptyState
          icon={Users}
          title={t("dashboard.community.empty")}
          action={{ label: t("dashboard.community.open"), to: "/community" }}
          className="py-4"
        />
      ) : (
        <ul className="space-y-3">
          {data.map((post) => (
            <li key={post.id} className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent text-brand">
                {post.type === "goal_completed" ? <Target className="h-4 w-4" aria-hidden /> : <Award className="h-4 w-4" aria-hidden />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {post.anonymous ? t("communityCard.anonymous") : post.public_profiles?.pseudonym || t("communityCard.member")}
                </p>
                <p className="line-clamp-2 text-sm text-muted-foreground wrap-break-word">{post.message}</p>
                {post.created_at && (
                  <p className="mt-0.5 text-caption text-muted-foreground">
                    {formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
};

export default RecentCommunityCard;

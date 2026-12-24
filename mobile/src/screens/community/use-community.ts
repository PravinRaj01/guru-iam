// The community's data, as the web's Community page reads it: the feed in pages
// of 20 (#290), the count of newer posts asked every 15 s while the tab is open
// (#291), the week's stats, the online heartbeat, loves, and the words for a
// refused post.
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { router, useIsFocused } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";

import { ApiError } from "@guru/shared/api/client";
import {
  CELEBRATIONS,
  COMMUNITY_POLL_MS,
  countNewPosts,
  FEED_PAGE_SIZE,
  feedPosts,
  getCommunityStats,
  HEARTBEAT_MS,
  isCrisisPause,
  newestPostTime,
  nextFeedPage,
  listPosts,
  lovePost,
  needsConfirmedEmail,
  sendHeartbeat,
  unlovePost,
  type CommunityPost,
} from "@guru/shared/api/communityService";
import type { TranslationKey } from "@guru/shared/i18n";

import { dialog } from "@/components/dialog";
import { isNetworkError } from "@/lib/problem";

type T = (key: TranslationKey) => string;

export type Feed = "latest" | "most-supported" | "week" | "my-posts";
export const FEEDS: readonly Feed[] = ["latest", "most-supported", "week", "my-posts"];
export type PopularBy = "likes" | "comments";

/** The web's keys, so a share or a love refreshes every list. */
export const FEED_KEY = ["community-interactions"] as const;
export const STATS_KEY = ["community-stats"] as const;
export const commentsKey = (postId: string) => ["community-comments", postId] as const;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Pages of 20; the list asks for the next at its end (#290). Not polled
 * (#291): `useNewPosts` says when there's something new. */
export function useFeed(feed: Feed, popularBy: PopularBy) {
  const query = useInfiniteQuery({
    queryKey: [...FEED_KEY, feed, popularBy],
    queryFn: ({ pageParam }) => {
      const options: Parameters<typeof listPosts>[0] = { type: CELEBRATIONS, limit: FEED_PAGE_SIZE, after: pageParam };
      if (feed === "my-posts") options.mine = true;
      if (feed === "week") options.since = new Date(Date.now() - WEEK_MS).toISOString();
      if (feed === "most-supported") options.sort = popularBy === "likes" ? "loves" : "comments";
      return listPosts(options);
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextFeedPage,
  });
  return { ...query, posts: query.data ? feedPosts(query.data.pages) : undefined };
}

/** How many posts are newer than the top one, asked every 15 s while the tab
 * is in front, on the newest-first feeds only (#291). */
export function useNewPosts(feed: Feed, posts: readonly CommunityPost[] | undefined) {
  const focused = useIsFocused();
  const newest = posts ? newestPostTime(posts) : undefined;
  const watches = feed === "latest" || feed === "week";
  const { data = 0 } = useQuery({
    queryKey: ["community-new", newest],
    queryFn: () => countNewPosts({ since: newest!, type: CELEBRATIONS }),
    enabled: watches && !!newest && focused,
    refetchInterval: focused ? COMMUNITY_POLL_MS : false,
  });
  return watches ? data : 0;
}

export function useStats() {
  const focused = useIsFocused();
  return useQuery({
    queryKey: STATS_KEY,
    queryFn: getCommunityStats,
    refetchInterval: focused ? COMMUNITY_POLL_MS * 2 : false,
  });
}

/** "Online now" counts members seen in the last five minutes: a beat every two minutes while here. */
export function useHeartbeat() {
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    const beat = () => {
      // Not from the background; "unknown" right after launch still counts.
      if (AppState.currentState !== "background") sendHeartbeat().catch(() => undefined);
    };
    beat();
    const timer = setInterval(beat, HEARTBEAT_MS);
    const subscription = AppState.addEventListener("change", (state) => state === "active" && beat());
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [focused]);
}

/** Every cached feed, every page, with one post changed. */
function patchPost(queryClient: QueryClient, postId: string, change: (post: CommunityPost) => CommunityPost) {
  queryClient.setQueriesData<InfiniteData<CommunityPost[]>>({ queryKey: FEED_KEY }, (data) =>
    data?.pages
      ? { ...data, pages: data.pages.map((page) => page.map((p) => (p.id === postId ? change(p) : p))) }
      : data,
  );
}

/** Loves or unloves at once on screen, then checks with the server. Throws if it failed. */
export function useLove() {
  const queryClient = useQueryClient();
  return async (post: CommunityPost) => {
    const loved = !post.loved_by_me;
    await queryClient.cancelQueries({ queryKey: FEED_KEY });
    patchPost(queryClient, post.id, (p) => ({
      ...p,
      loved_by_me: loved,
      love_count: Math.max(0, p.love_count + (loved ? 1 : -1)),
    }));
    try {
      await (loved ? lovePost(post.id) : unlovePost(post.id));
    } finally {
      void queryClient.invalidateQueries({ queryKey: FEED_KEY });
      void queryClient.invalidateQueries({ queryKey: STATS_KEY });
    }
  };
}

/**
 * #288: true when the server held a post, comment or edit that sounds like a
 * crisis. The dialog offers the helplines; "Post anyway" runs `again`, which
 * sends it with crisisOk.
 */
export function crisisPause(error: unknown, t: T, again: () => unknown): boolean {
  if (!isCrisisPause(error)) return false;
  dialog.alert(t("crisis.pause.title"), t("crisis.pause.description"), [
    { text: t("crisis.pause.helplines"), onPress: () => router.push("/crisis-help") },
    { text: t("crisis.pause.post"), onPress: again },
    { text: t("crisis.pause.back"), style: "cancel" },
  ]);
  return true;
}

/** The title and words for a post, comment or edit that didn't go through. */
export function refusal(
  error: unknown,
  t: T,
  failed: TranslationKey = "common.error",
): { title: string; body: string } {
  if (needsConfirmedEmail(error)) return { title: t("community.confirmFirst"), body: t("community.confirmFirstDesc") };
  if (error instanceof ApiError && error.status === 422)
    return { title: t("community.notAllowed"), body: error.message || t("auth.somethingWrong") };
  if (error instanceof ApiError) return { title: t(failed), body: error.message || t("auth.somethingWrong") };
  return { title: t(failed), body: t(isNetworkError(error) ? "mobile.needsConnection" : "auth.somethingWrong") };
}

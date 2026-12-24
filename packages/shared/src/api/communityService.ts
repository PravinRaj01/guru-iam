// The community feed: posts, loves, comments, stats and the online heartbeat.
// Field names match the table columns, as the old queries returned them;
// the author sits under `public_profiles`, as the old join named it.
import { ApiError, apiClient } from "./client";

export type PostType = "milestone" | "milestone_share" | "support_given" | "goal_completed";

/** The server refused a post or comment because the email isn't confirmed yet (#145). */
export const needsConfirmedEmail = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 403 && String(error.detail).includes("Confirm your email");

/**
 * #288: the server held a post, edit or comment that sounds like a suicide or
 * self-harm crisis (409). Show the helplines first; sending it again with
 * `crisisOk` posts it.
 */
export const isCrisisPause = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.status === 409 &&
  typeof error.detail === "object" &&
  error.detail !== null &&
  (error.detail as { code?: unknown }).code === "crisis";

/** What the feed shows: day milestones and finished goals members shared (#185). */
export const CELEBRATIONS: readonly PostType[] = ["milestone", "goal_completed"];

export interface CommunityPost {
  id: string;
  type: string;
  message: string | null;
  anonymous: boolean | null;
  created_at: string | null;
  /** null for anonymous posts */
  public_profiles: { pseudonym: string | null; level: number | null; xp: number | null } | null;
  love_count: number;
  comment_count: number;
  loved_by_me: boolean;
  is_mine: boolean;
}

export interface CommunityComment {
  id: string;
  interaction_id: string;
  content: string;
  created_at: string;
  public_profiles: { pseudonym: string | null } | null;
  is_mine: boolean;
}

export interface CommunityStats {
  total_members: number;
  online_members: number;
  milestones_this_week: number;
  loves_this_week: number;
  comments_this_week: number;
}

/** How often the community views poll while the tab is visible. The feed
 * itself asks only how many posts are new (`countNewPosts`, #291). */
export const COMMUNITY_POLL_MS = 15_000;

/** How often an open Community screen says the member is online (the server
 * counts anyone seen in the last five minutes). */
export const HEARTBEAT_MS = 120_000;

/** Posts per page of the feed (#290). */
export const FEED_PAGE_SIZE = 20;

/** The page after `page`, or undefined at the end: `after` the last post. */
export const nextFeedPage = (page: readonly CommunityPost[]): string | undefined =>
  page.length < FEED_PAGE_SIZE ? undefined : page[page.length - 1]?.id;

/** The pages as one list, each post once: a post that moved up between two
 * pages (it got loves meanwhile) isn't shown twice. */
export const feedPosts = (pages: readonly (readonly CommunityPost[])[] | undefined): CommunityPost[] => {
  const seen = new Set<string>();
  return (pages ?? []).flat().filter((post) => !seen.has(post.id) && (seen.add(post.id), true));
};

/** The newest post time in the list, for asking how many are newer. */
export const newestPostTime = (posts: readonly CommunityPost[]): string | undefined =>
  posts.reduce<string | undefined>((max, p) => (p.created_at && (!max || p.created_at > max) ? p.created_at : max), undefined);

/** Newest first unless `sort` says otherwise. `since` is an inclusive ISO time. */
export const listPosts = (
  options: {
    type?: PostType | readonly PostType[];
    mine?: boolean;
    since?: string;
    sort?: "recent" | "loves" | "comments";
    limit?: number;
    /** The last post of the page before: the next page follows it (#290). */
    after?: string;
  } = {},
): Promise<CommunityPost[]> => apiClient.get<CommunityPost[]>("/community/posts", { params: options });

/** How many posts arrived after `since` (exclusive), for the "new posts" button (#291). */
export const countNewPosts = (options: { since: string; type?: PostType | readonly PostType[] }): Promise<number> =>
  apiClient.get<{ count: number }>("/community/posts/new", { params: options }).then((r) => r.count);

/**
 * Moderated on the server: refused content rejects with a 422 and the reason,
 * and words that sound like a crisis with a 409 (`isCrisisPause`).
 */
export const createPost = (
  post: { message: string; type?: PostType; anonymous?: boolean },
  crisisOk = false,
): Promise<CommunityPost> =>
  apiClient.post<CommunityPost>("/community/posts", crisisOk ? { ...post, crisis_ok: true } : post);

export const editPost = (postId: string, message: string, crisisOk = false): Promise<CommunityPost> =>
  apiClient.patch<CommunityPost>(`/community/posts/${postId}`, crisisOk ? { message, crisis_ok: true } : { message });

/** Its comments and loves go with it. */
export const deletePost = (postId: string): Promise<void> =>
  apiClient.delete<void>(`/community/posts/${postId}`);

export const lovePost = (postId: string): Promise<void> =>
  apiClient.put<void>(`/community/posts/${postId}/love`);

export const unlovePost = (postId: string): Promise<void> =>
  apiClient.delete<void>(`/community/posts/${postId}/love`);

/** Oldest first. */
export const listComments = (postId: string): Promise<CommunityComment[]> =>
  apiClient.get<CommunityComment[]>(`/community/posts/${postId}/comments`);

/** Moderated on the server, like posts. */
export const addComment = (postId: string, content: string, crisisOk = false): Promise<CommunityComment> =>
  apiClient.post<CommunityComment>(
    `/community/posts/${postId}/comments`,
    crisisOk ? { content, crisis_ok: true } : { content },
  );

export const deleteComment = (commentId: string): Promise<void> =>
  apiClient.delete<void>(`/community/comments/${commentId}`);

/** Marks the user as online for the next five minutes. */
export const sendHeartbeat = (): Promise<void> => apiClient.post<void>("/community/heartbeat");

export const getCommunityStats = (): Promise<CommunityStats> =>
  apiClient.get<CommunityStats>("/community/stats");

// --- reports, blocks and moderation (#289) ---

export type ReportReason = "harassment" | "unsafe" | "spam" | "other";

/** In the order the report form lists them. */
export const REPORT_REASONS: readonly ReportReason[] = ["harassment", "unsafe", "spam", "other"];

/** Longest optional note on a report. */
export const REPORT_DETAILS_MAX = 300;

export interface ReportInput {
  reason: ReportReason;
  details?: string;
}

const reportBody = ({ reason, details }: ReportInput) =>
  details?.trim() ? { reason, details: details.trim() } : { reason };

/** The reader stops seeing the post at once; three members' reports hide it
 * for everyone until a moderator looks. */
export const reportPost = (postId: string, report: ReportInput): Promise<void> =>
  apiClient.post<void>(`/community/posts/${postId}/report`, reportBody(report));

export const reportComment = (commentId: string, report: ReportInput): Promise<void> =>
  apiClient.post<void>(`/community/comments/${commentId}/report`, reportBody(report));

/** Blocks whoever wrote the post or comment. Neither member then sees the
 * other's posts or comments. Anonymous writers stay anonymous. */
export const blockAuthor = (target: { postId: string } | { commentId: string }): Promise<void> =>
  apiClient.post<void>(
    "/community/blocks",
    "postId" in target ? { post_id: target.postId } : { comment_id: target.commentId },
  );

export interface CommunityBlock {
  id: string;
  /** null when the block came from an anonymous post */
  pseudonym: string | null;
  created_at: string;
}

/** Newest first. */
export const listBlocks = (): Promise<CommunityBlock[]> => apiClient.get<CommunityBlock[]>("/community/blocks");

export const unblock = (blockId: string): Promise<void> => apiClient.delete<void>(`/community/blocks/${blockId}`);

export interface ReportedItem {
  kind: "post" | "comment";
  id: string;
  text: string | null;
  /** null for an anonymous post */
  author: string | null;
  anonymous: boolean;
  created_at: string | null;
  /** set once three members reported it, or a moderator hid it */
  hidden_at: string | null;
  report_count: number;
  reasons: Partial<Record<ReportReason, number>>;
  details: string[];
  first_reported_at: string;
}

/** Moderators and admins: posts and comments with open reports, most reported first. */
export const listReported = (): Promise<ReportedItem[]> =>
  apiClient.get<ReportedItem[]>("/community/moderation/reports");

const moderatedPath = (item: Pick<ReportedItem, "kind" | "id">) =>
  `/community/moderation/${item.kind === "post" ? "posts" : "comments"}/${item.id}`;

/** Hide keeps it from everyone but its author; restore shows it again. Both close its reports. */
export const moderateItem = (item: Pick<ReportedItem, "kind" | "id">, action: "hide" | "restore"): Promise<void> =>
  apiClient.post<void>(`${moderatedPath(item)}/${action}`);

/** Removes it for good. */
export const removeReported = (item: Pick<ReportedItem, "kind" | "id">): Promise<void> =>
  apiClient.delete<void>(moderatedPath(item));

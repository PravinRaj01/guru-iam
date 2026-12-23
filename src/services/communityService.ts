// The community feed: posts, loves, comments, stats and the online heartbeat.
// Field names match the table columns, as the old queries returned them;
// the author sits under `public_profiles`, as the old join named it.
import { ApiError, apiClient } from "@/services/apiClient";

export type PostType = "milestone" | "milestone_share" | "support_given" | "goal_completed";

/** The server refused a post or comment because the email isn't confirmed yet (#145). */
export const needsConfirmedEmail = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 403 && String(error.detail).includes("Confirm your email");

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

/** How often the community views poll while the tab is visible. */
export const COMMUNITY_POLL_MS = 15_000;

/** Newest first unless `sort` says otherwise. `since` is an inclusive ISO time. */
export const listPosts = (
  options: {
    type?: PostType | readonly PostType[];
    mine?: boolean;
    since?: string;
    sort?: "recent" | "loves" | "comments";
    limit?: number;
  } = {},
): Promise<CommunityPost[]> => apiClient.get<CommunityPost[]>("/community/posts", { params: options });

/** Moderated on the server: refused content rejects with a 422 and the reason. */
export const createPost = (post: {
  message: string;
  type?: PostType;
  anonymous?: boolean;
}): Promise<CommunityPost> => apiClient.post<CommunityPost>("/community/posts", post);

export const editPost = (postId: string, message: string): Promise<CommunityPost> =>
  apiClient.patch<CommunityPost>(`/community/posts/${postId}`, { message });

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
export const addComment = (postId: string, content: string): Promise<CommunityComment> =>
  apiClient.post<CommunityComment>(`/community/posts/${postId}/comments`, { content });

export const deleteComment = (commentId: string): Promise<void> =>
  apiClient.delete<void>(`/community/comments/${commentId}`);

/** Marks the user as online for the next five minutes. */
export const sendHeartbeat = (): Promise<void> => apiClient.post<void>("/community/heartbeat");

export const getCommunityStats = (): Promise<CommunityStats> =>
  apiClient.get<CommunityStats>("/community/stats");

// The in-app notification list behind the top-bar bell (#143). The server
// stores the type and its numbers; notificationText words them.
import { apiClient } from "@/services/apiClient";

export type NotificationType = "daily_reminder" | "weekly_report" | "milestone_alert" | "coach_check_in";

export interface AppNotification {
  id: string;
  type: NotificationType;
  data: Record<string, unknown>;
  url: string;
  read_at: string | null;
  created_at: string;
}

export interface NotificationList {
  items: AppNotification[];
  /** Across all of them, not only the ones returned. */
  unread: number;
}

export const listNotifications = (): Promise<NotificationList> =>
  apiClient.get<NotificationList>("/notifications");

/** No ids: marks everything read. Returns what's still unread. */
export const markNotificationsRead = (ids?: string[]): Promise<{ unread: number }> =>
  apiClient.post<{ unread: number }>("/notifications/read", ids ? { ids } : {});

/** Puts the given ones back to unread. */
export const markNotificationsUnread = (ids: string[]): Promise<{ unread: number }> =>
  apiClient.post<{ unread: number }>("/notifications/unread", { ids });

export const removeNotification = (id: string): Promise<void> => apiClient.delete<void>(`/notifications/${id}`);

/** Removes all of them; cleared reminders aren't sent again. */
export const clearNotifications = (): Promise<void> => apiClient.delete<void>("/notifications");

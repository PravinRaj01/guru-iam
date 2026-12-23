// The notification list (#143, #236), as the web's bell has it: fetched when
// the app comes forward and every minute while it's open. Marking, removing
// and clearing change the list at once and go back if the server says no.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";

import {
  clearNotifications,
  listNotifications,
  markNotificationsRead,
  markNotificationsUnread,
  removeNotification,
  type AppNotification,
  type NotificationList,
} from "@guru/shared/api/notificationService";

import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";

export const NOTIFICATIONS_KEY = ["notifications"] as const;

const unreadOf = (items: AppNotification[]) => items.filter((n) => !n.read_at).length;

export function useNotifications() {
  const { status } = useAuth();
  const { t } = useLanguage();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: listNotifications,
    enabled: status === "signedIn",
    refetchInterval: 60_000,
  });

  /** A change made to the cached list first. `allRead` sets the count to 0,
   * which also covers unread ones beyond the 20 loaded. */
  const useChange = <V,>(
    run: (vars: V) => Promise<unknown>,
    change: (items: AppNotification[], vars: V) => { items: AppNotification[]; allRead?: boolean },
  ) =>
    useMutation({
      mutationFn: run,
      onMutate: async (vars: V) => {
        await queryClient.cancelQueries({ queryKey: NOTIFICATIONS_KEY });
        const before = queryClient.getQueryData<NotificationList>(NOTIFICATIONS_KEY);
        if (before) {
          const { items, allRead } = change(before.items, vars);
          const shift = unreadOf(items) - unreadOf(before.items);
          queryClient.setQueryData<NotificationList>(NOTIFICATIONS_KEY, {
            items,
            unread: allRead ? 0 : Math.max(0, before.unread + shift),
          });
        }
        return { before };
      },
      onError: (_error, _vars, context) => {
        if (context?.before) queryClient.setQueryData(NOTIFICATIONS_KEY, context.before);
        Alert.alert(t("notifications.actionFailed"), t("mobile.needsConnection"));
      },
      onSettled: () => queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
    });

  const now = () => new Date().toISOString();
  const markRead = useChange(
    (ids?: string[]) => markNotificationsRead(ids),
    (items, ids) => ({
      items: items.map((n) => (!n.read_at && (!ids || ids.includes(n.id)) ? { ...n, read_at: now() } : n)),
      allRead: !ids,
    }),
  );
  const markUnread = useChange(
    (ids: string[]) => markNotificationsUnread(ids),
    (items, ids) => ({ items: items.map((n) => (ids.includes(n.id) ? { ...n, read_at: null } : n)) }),
  );
  const remove = useChange(
    (id: string) => removeNotification(id),
    (items, id) => ({ items: items.filter((n) => n.id !== id) }),
  );
  const clear = useChange(
    (_: void) => clearNotifications(),
    () => ({ items: [], allRead: true }),
  );

  return {
    query,
    items: query.data?.items ?? [],
    unread: query.data?.unread ?? 0,
    markRead: (ids?: string[]) => markRead.mutate(ids),
    markUnread: (ids: string[]) => markUnread.mutate(ids),
    remove: (id: string) => remove.mutate(id),
    clear: () => clear.mutate(),
  };
}

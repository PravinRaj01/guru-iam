// The bell's list (#143): polled every minute and on focus, as the rest of
// the app replaced realtime (Part 4). Marking, removing and clearing update
// the list at once and roll back if the server says no.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@guru/shared/logic/errors";
import {
  clearNotifications,
  listNotifications,
  markNotificationsRead,
  markNotificationsUnread,
  removeNotification,
  type AppNotification,
  type NotificationList,
} from "@guru/shared/api/notificationService";

export const notificationsKey = (userId: string | undefined) => ["notifications", userId] as const;

const unreadOf = (items: AppNotification[]) => items.filter((n) => !n.read_at).length;

export function useNotifications() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const key = notificationsKey(user?.id);

  const query = useQuery({
    queryKey: key,
    queryFn: listNotifications,
    enabled: !!user,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  /** A mutation that changes the cached list first. `allRead` sets the count
   * to 0, which also covers unread items beyond the 20 that were loaded. */
  const useChange = <V>(
    run: (vars: V) => Promise<unknown>,
    change: (items: AppNotification[], vars: V) => { items: AppNotification[]; allRead?: boolean },
  ) =>
    useMutation({
      mutationFn: run,
      onMutate: async (vars: V) => {
        await queryClient.cancelQueries({ queryKey: key });
        const before = queryClient.getQueryData<NotificationList>(key);
        if (before) {
          const { items, allRead } = change(before.items, vars);
          const shift = unreadOf(items) - unreadOf(before.items);
          queryClient.setQueryData<NotificationList>(key, {
            items,
            unread: allRead ? 0 : Math.max(0, before.unread + shift),
          });
        }
        return { before };
      },
      onError: (error, _vars, context) => {
        if (context?.before) queryClient.setQueryData(key, context.before);
        toast({ title: t("notifications.actionFailed"), description: errorMessage(error), variant: "destructive" });
      },
      onSettled: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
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
    items: query.data?.items ?? [],
    unread: query.data?.unread ?? 0,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
    markRead: (ids?: string[]) => markRead.mutate(ids),
    markUnread: (ids: string[]) => markUnread.mutate(ids),
    remove: (id: string) => remove.mutate(id),
    clearAll: () => clear.mutate(),
  };
}

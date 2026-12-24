// Notifications (#236), the web's bell as a screen: reminders, weekly
// reports, milestones and coach check-ins, newest first, in two groups of at
// most seven (new, earlier). The top card says what a tap does and holds
// "mark all read" and "clear all". With nothing yet, it says how to get some.
import { router } from "expo-router";
import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import type { AppNotification } from "@guru/shared/api/notificationService";

import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ErrorState, LoadingState } from "@/components/states";
import { dialog } from "@/components/dialog";
import { appRoute } from "@/lib/notification-routes";
import { useNotifications } from "@/lib/use-notifications";
import { useLanguage } from "@/providers/language-provider";
import { usePush } from "@/providers/push-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

import { NotificationItem } from "./item";

// Miller's law: at most seven in each group.
const PER_GROUP = 7;

export function Notifications() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const bell = useNotifications();
  const push = usePush();
  const [refreshing, setRefreshing] = useState(false);
  const fresh = bell.items.filter((n) => !n.read_at).slice(0, PER_GROUP);
  const earlier = bell.items.filter((n) => n.read_at).slice(0, PER_GROUP);

  const open = (n: AppNotification) => {
    if (!n.read_at) bell.markRead([n.id]);
    router.push(appRoute(n.url));
  };
  const clearAll = () =>
    dialog.alert(t("notifications.clearTitle"), t("notifications.clearDesc"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("notifications.clearConfirm"), style: "destructive", onPress: bell.clear },
    ]);
  const refresh = async () => {
    setRefreshing(true);
    await bell.query.refetch();
    setRefreshing(false);
  };

  const group = (title: string, items: AppNotification[]) =>
    items.length ? (
      <Card title={title}>
        <View style={styles.list}>
          {items.map((n) => (
            <NotificationItem
              key={n.id}
              item={n}
              onOpen={() => open(n)}
              onToggleRead={() => (n.read_at ? bell.markUnread([n.id]) : bell.markRead([n.id]))}
              onRemove={() => bell.remove(n.id)}
            />
          ))}
        </View>
      </Card>
    ) : null;

  let body;
  if (bell.query.isPending) {
    body = <LoadingState />;
  } else if (bell.query.isError && !bell.query.data) {
    body = <ErrorState onRetry={() => void bell.query.refetch()} retrying={bell.query.isFetching} />;
  } else if (bell.items.length === 0) {
    const pushOff = push.permission !== null && push.permission !== "granted";
    body = (
      <Card title={t("notifications.empty")} hint={t("notifications.emptyHint")}>
        {pushOff ? (
          <Button label={t("mobile.push.turnOn")} onPress={() => void push.turnOn().catch(() => undefined)} />
        ) : (
          <Button
            label={t("notifications.emptyAction")}
            variant="outline"
            onPress={() => router.push({ pathname: "/settings/[section]", params: { section: "reminders" } })}
          />
        )}
      </Card>
    );
  } else {
    body = (
      <>
        <Card hint={t("notifications.hint")}>
          <View style={styles.actions}>
            <Button
              label={t("notifications.markAll")}
              variant="outline"
              disabled={bell.unread === 0}
              onPress={() => bell.markRead()}
              style={styles.action}
            />
            <Button label={t("notifications.clearAll")} variant="ghost" onPress={clearAll} style={styles.action} />
          </View>
        </Card>
        {group(t("notifications.new"), fresh)}
        {group(t("notifications.earlier"), earlier)}
      </>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={refresh}
          colors={[colors.primary]}
          tintColor={colors.primary}
        />
      }
    >
      {body}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  list: { gap: spacing.xs },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  action: { flexGrow: 1 },
});

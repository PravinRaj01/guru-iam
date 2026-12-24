// One notification: its icon, title, line and when, with a dot while unread.
// A tap opens its screen and marks it read; a long press (or the screen
// reader's actions) marks it read or unread, or removes it.
import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { Pressable, StyleSheet, View } from "react-native";

import type { AppNotification, NotificationType } from "@guru/shared/api/notificationService";
import { dateLocales } from "@guru/shared/i18n";
import { notificationText } from "@guru/shared/logic/notificationText";
import { relativeTime } from "@guru/shared/logic/relativeTime";

import { AppText } from "@/components/app-text";
import { dialog, OPTION_ICONS } from "@/components/dialog";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing, type Palette } from "@/theme";

const ICONS: Record<NotificationType, { sf: SFSymbol; md: AndroidSymbol; color: keyof Palette }> = {
  daily_reminder: { sf: "calendar.badge.checkmark", md: "event_available", color: "primary" },
  weekly_report: { sf: "chart.bar.fill", md: "bar_chart", color: "chart-3" },
  milestone_alert: { sf: "trophy.fill", md: "emoji_events", color: "warning-strong" },
  coach_check_in: { sf: "bubble.left.and.bubble.right.fill", md: "forum", color: "chart-5" },
  community_comment: { sf: "bubble.left.fill", md: "chat_bubble", color: "chart-2" },
  community_love: { sf: "heart.fill", md: "favorite", color: "destructive" },
};

export function NotificationItem({
  item,
  onOpen,
  onToggleRead,
  onRemove,
}: {
  item: AppNotification;
  onOpen: () => void;
  onToggleRead: () => void;
  onRemove: () => void;
}) {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const { title, body } = notificationText(item, t);
  const icon = ICONS[item.type] ?? ICONS.daily_reminder;
  const unread = !item.read_at;
  const when = relativeTime(item.created_at, dateLocales[language]);
  const toggleLabel = t(unread ? "notifications.markRead" : "notifications.markUnread");

  const options = () =>
    dialog.alert(
      title,
      undefined,
      [
        { text: toggleLabel, icon: OPTION_ICONS.check, onPress: onToggleRead },
        { text: t("notifications.remove"), style: "destructive", icon: OPTION_ICONS.delete, onPress: onRemove },
        { text: t("common.cancel"), style: "cancel" },
      ],
      { sheet: true },
    );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${unread ? `${t("notifications.new")}, ` : ""}${title}. ${body}. ${when}`}
      accessibilityActions={[
        { name: "toggleRead", label: toggleLabel },
        { name: "remove", label: t("notifications.remove") },
      ]}
      onAccessibilityAction={(event) => (event.nativeEvent.actionName === "remove" ? onRemove() : onToggleRead())}
      onPress={onOpen}
      onLongPress={options}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.accent }]}
    >
      <View style={[styles.chip, { backgroundColor: `${colors[icon.color]}26` }]}>
        <SymbolView name={{ ios: icon.sf, android: icon.md, web: icon.md }} size={20} tintColor={colors[icon.color]} />
      </View>
      <View style={styles.text}>
        <AppText weight={unread ? "600" : "500"}>{title}</AppText>
        <AppText tone="muted">{body}</AppText>
        <AppText variant="caption" tone="muted">
          {when}
        </AppText>
      </View>
      {unread ? <View style={[styles.dot, { backgroundColor: colors.primary }]} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
    minHeight: MIN_TOUCH,
  },
  chip: { width: 36, height: 36, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, gap: 2 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: spacing.sm },
});

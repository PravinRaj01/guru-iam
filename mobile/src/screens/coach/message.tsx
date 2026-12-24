// One chat message: the member's on the right in the brand colour, the
// coach's on the left on the card surface, with its markdown drawn. Under a
// reply that made something, buttons open it ("Open journal", #270).
import { router, type Href } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, View } from "react-native";

import type { ChatMessage } from "@guru/shared/api/chatService";
import { COACH_DESTINATION_LABELS, coachDestinations, type CoachDestination } from "@guru/shared/logic/coachActions";

import { AppText } from "@/components/app-text";
import { MarkdownText } from "@/components/markdown-text";
import { progressTab, recoveryTab } from "@/lib/sections";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

/** The screens a coach reply's buttons open. */
const DESTINATION_ROUTES: Record<CoachDestination, Href> = {
  journal: recoveryTab("journal"),
  goals: recoveryTab("goals"),
  coping: recoveryTab("coping"),
  progress: progressTab("progress"),
  check_in: "/check-in",
  achievements: progressTab("achievements"),
  health: progressTab("health"),
  community: "/community",
  reminders: "/settings/reminders",
};

export function Message({ message }: { message: ChatMessage }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const mine = message.role === "user";
  const destinations = mine ? [] : coachDestinations(message.metadata);
  const bubble = (
    <View
      style={[
        styles.bubble,
        mine
          ? [styles.mine, { backgroundColor: colors.primary }]
          : [styles.theirs, { backgroundColor: colors.card, borderColor: colors.border }],
      ]}
    >
      {mine ? (
        <AppText style={{ color: colors["primary-foreground"] }}>{message.content}</AppText>
      ) : (
        <MarkdownText>{message.content}</MarkdownText>
      )}
    </View>
  );
  if (destinations.length === 0) return bubble;
  return (
    <View style={styles.withLinks}>
      {bubble}
      <View style={styles.links}>
        {destinations.map((to) => (
          <Pressable
            key={to}
            accessibilityRole="link"
            onPress={() => router.push(DESTINATION_ROUTES[to])}
            style={({ pressed }) => [
              styles.link,
              { borderColor: colors.primary, backgroundColor: pressed ? `${colors.primary}26` : `${colors.primary}14` },
            ]}
          >
            <AppText weight="600" style={{ color: colors.primary }}>
              {t(COACH_DESTINATION_LABELS[to])}
            </AppText>
            <SymbolView
              name={{ ios: "arrow.right", android: "arrow_forward", web: "arrow_forward" }}
              size={14}
              tintColor={colors.primary}
            />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** "Thinking…" in the coach's place while it answers. */
export function Thinking() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.bubble, styles.theirs, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      <AppText tone="muted">{t("chatbot.thinking")}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: { maxWidth: "88%", borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  mine: { alignSelf: "flex-end", borderBottomRightRadius: radius.sm },
  theirs: { alignSelf: "flex-start", borderWidth: StyleSheet.hairlineWidth, borderBottomLeftRadius: radius.sm },
  withLinks: { gap: spacing.xs },
  links: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, maxWidth: "88%" },
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: MIN_TOUCH,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: MIN_TOUCH / 2,
  },
});

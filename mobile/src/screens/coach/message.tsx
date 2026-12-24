// One chat message: the member's on the right in the brand colour, the
// coach's on the left on the card surface, with its markdown drawn.
import { StyleSheet, View } from "react-native";

import type { ChatMessage } from "@guru/shared/api/chatService";

import { AppText } from "@/components/app-text";
import { MarkdownText } from "@/components/markdown-text";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing } from "@/theme";

export function Message({ message }: { message: ChatMessage }) {
  const { colors } = useTheme();
  const mine = message.role === "user";
  return (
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
});

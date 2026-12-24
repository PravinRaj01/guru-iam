// A post's comments as a sheet over the feed (the web's CommentsDialog): read
// them, add a supportive one (moderated on the server), delete your own,
// report someone else's or block its writer (#289). The list refreshes every
// 15 s while open, as the web does.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";

import { addComment, COMMUNITY_POLL_MS, deleteComment, listComments } from "@guru/shared/api/communityService";
import { dateLocales, fill } from "@guru/shared/i18n";
import { relativeTime } from "@guru/shared/logic/relativeTime";

import { AppText } from "@/components/app-text";
import { IconButton } from "@/components/icon-button";
import { ErrorState, LoadingState } from "@/components/states";
import { TextField } from "@/components/text-field";
import { dialog } from "@/components/dialog";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing } from "@/theme";

import { commentsKey, crisisPause, FEED_KEY, refusal, safetyOptions, STATS_KEY } from "./use-community";

const MAX = 500;

export function Comments() {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const { id = "", anonymous } = useLocalSearchParams<{ id: string; anonymous?: string }>();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const comments = useQuery({
    queryKey: commentsKey(id),
    queryFn: () => listComments(id),
    enabled: !!id,
    refetchInterval: COMMUNITY_POLL_MS,
  });
  const rows = comments.data ?? [];

  // After your own change: this list now, and the feed's comment count.
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: commentsKey(id) });
    void queryClient.invalidateQueries({ queryKey: FEED_KEY });
    void queryClient.invalidateQueries({ queryKey: STATS_KEY });
  };

  const send = async (crisisOk = false) => {
    const content = text.trim();
    if (!content || sending) return;
    setSending(true);
    try {
      await addComment(id, content, crisisOk);
      setText("");
      refresh();
    } catch (error) {
      if (crisisPause(error, t, () => send(true))) return;
      const { title, body } = refusal(error, t);
      dialog.alert(title, body, undefined, { tone: "error" });
    } finally {
      setSending(false);
    }
  };

  const remove = (commentId: string) =>
    dialog.alert(t("community.comments.delete"), undefined, [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: async () => {
          try {
            await deleteComment(commentId);
            refresh();
          } catch (error) {
            const { title, body } = refusal(error, t);
            dialog.alert(title, body, undefined, { tone: "error" });
          }
        },
      },
    ]);

  const options = (commentId: string) =>
    dialog.alert(
      t("community.card.commentOptions"),
      undefined,
      [...safetyOptions({ commentId }, t, refresh), { text: t("common.cancel"), style: "cancel" }],
      { sheet: true },
    );

  let list;
  if (comments.isPending) list = <LoadingState compact />;
  else if (comments.isError && !comments.data)
    list = <ErrorState onRetry={() => void comments.refetch()} retrying={comments.isFetching} />;
  else if (rows.length === 0)
    list = (
      <AppText tone="muted" style={styles.center}>
        {t("community.comments.empty")}
      </AppText>
    );
  else
    list = rows.map((c) => (
      <View key={c.id} style={[styles.comment, { backgroundColor: colors.muted }]}>
        <View style={[styles.avatar, { backgroundColor: colors.card }]}>
          <SymbolView
            name={{ ios: "person.fill", android: "person", web: "person" }}
            size={16}
            tintColor={colors["muted-foreground"]}
          />
        </View>
        <View style={styles.flex}>
          <View style={styles.commentHead}>
            <AppText variant="caption" weight="600" style={styles.flex}>
              {anonymous === "1"
                ? t("community.comments.anonymous")
                : c.public_profiles?.pseudonym || t("community.card.member")}
            </AppText>
            <AppText variant="caption" tone="muted">
              {relativeTime(c.created_at, dateLocales[language])}
            </AppText>
          </View>
          <AppText>{c.content}</AppText>
        </View>
        {c.is_mine ? (
          <IconButton
            icon={{ ios: "trash", android: "delete", web: "delete" }}
            label={t("community.comments.delete")}
            color={colors.destructive}
            onPress={() => remove(c.id)}
          />
        ) : (
          <IconButton
            icon={{ ios: "ellipsis", android: "more_vert", web: "more_vert" }}
            label={t("community.card.commentOptions")}
            onPress={() => options(c.id)}
          />
        )}
      </View>
    ));

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AppText variant="title" weight="700" accessibilityRole="header">
          {fill(t("community.comments.title"), { count: rows.length })}
        </AppText>
        <View style={styles.list}>{list}</View>
      </ScrollView>
      <View style={[styles.composer, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
        <View style={styles.flex}>
          <TextField
            label={t("community.comments.placeholder")}
            value={text}
            onChangeText={(value) => setText(value.slice(0, MAX))}
            multiline
            editable={!sending}
          />
          <AppText variant="caption" tone="muted" style={styles.count}>
            {`${text.length}/${MAX}`}
          </AppText>
        </View>
        <IconButton
          icon={{ ios: "paperplane.fill", android: "send", web: "send" }}
          label={t("community.comments.send")}
          color={colors.primary}
          disabled={!text.trim() || sending}
          onPress={() => void send()}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg },
  list: { gap: spacing.sm },
  center: { textAlign: "center", paddingVertical: spacing.xl },
  comment: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
  },
  avatar: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1 },
  commentHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: 2 },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
    padding: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  count: { textAlign: "right", marginTop: 2 },
});

// The conversations sheet: open, start a new chat, rename (in place) and
// delete (asked first); search once there are more than seven. Picking one
// closes the sheet and opens it.
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { customTitle, deleteConversation, renameConversation, type Conversation } from "@guru/shared/api/chatService";
import { dateLocales } from "@guru/shared/i18n";
import { relativeTime } from "@guru/shared/logic/relativeTime";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { IconButton } from "@/components/icon-button";
import { ErrorState, LoadingState } from "@/components/states";
import { TextField } from "@/components/text-field";
import { dialog } from "@/components/dialog";
import { problemText } from "@/lib/problem";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

import { CONVERSATIONS_KEY, messagesKey, useConversations } from "./use-coach";

/** Opens a chat (or "new") in the Coach tab and closes the sheet. */
const open = (conversation: string) =>
  router.dismissTo({ pathname: "/coach", params: { conversation, at: String(Date.now()) } });

export function Chats() {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const conversations = useConversations();
  const [search, setSearch] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const name = (c: Conversation) => customTitle(c.title) ?? t("chatbot.untitled");
  const query = search.trim().toLowerCase();
  const rows = (conversations.data ?? []).filter((c) => !query || name(c).toLowerCase().includes(query));

  const saveName = async () => {
    if (!renaming || !renaming.title.trim()) return;
    setSaving(true);
    setProblem(null);
    try {
      await renameConversation(renaming.id, renaming.title.trim());
      setRenaming(null);
      void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
    } catch (error) {
      setProblem(problemText(error, t, "chatbot.renameFailed"));
    } finally {
      setSaving(false);
    }
  };

  const remove = (c: Conversation) =>
    dialog.alert(t("chatbot.deleteTitle"), t("chatbot.deleteDesc"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("chatbot.deleteConfirm"),
        style: "destructive",
        onPress: async () => {
          try {
            await deleteConversation(c.id); // its messages go with it
            queryClient.removeQueries({ queryKey: messagesKey(c.id) });
            void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
          } catch (error) {
            dialog.alert(t("mobile.coach.deleteFailed"), problemText(error, t, "auth.somethingWrong"), undefined, {
              tone: "error",
            });
          }
        },
      },
    ]);

  let list;
  if (conversations.isPending) list = <LoadingState compact />;
  else if (conversations.isError && !conversations.data)
    list = <ErrorState onRetry={() => void conversations.refetch()} retrying={conversations.isFetching} />;
  else if (!conversations.data?.length) list = <AppText tone="muted">{t("chatbot.noChats")}</AppText>;
  else if (rows.length === 0) list = <AppText tone="muted">{t("chatbot.noMatches")}</AppText>;
  else
    list = rows.map((c) =>
      renaming?.id === c.id ? (
        <View key={c.id} style={[styles.rename, { borderColor: colors.border }]}>
          <TextField
            label={t("chatbot.renameTitle")}
            hint={t("mobile.coach.renameHint")}
            placeholder={t("chatbot.renamePlaceholder")}
            value={renaming.title}
            onChangeText={(title) => setRenaming({ id: c.id, title })}
            editable={!saving}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={() => void saveName()}
          />
          {problem ? <AppText style={{ color: colors.destructive }}>{problem}</AppText> : null}
          <Button
            label={t("chatbot.renameSave")}
            loading={saving}
            disabled={!renaming.title.trim()}
            onPress={() => void saveName()}
          />
          <Button variant="ghost" label={t("common.cancel")} disabled={saving} onPress={() => setRenaming(null)} />
        </View>
      ) : (
        <View key={c.id} style={[styles.row, { borderColor: colors.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={name(c)}
            onPress={() => open(c.id)}
            style={({ pressed }) => [styles.open, pressed && { backgroundColor: colors.muted }]}
          >
            <AppText weight="600" numberOfLines={1}>
              {name(c)}
            </AppText>
            <AppText variant="caption" tone="muted">
              {relativeTime(c.updated_at, dateLocales[language])}
            </AppText>
          </Pressable>
          <IconButton
            icon={{ ios: "pencil", android: "edit", web: "edit" }}
            label={`${t("chatbot.rename")}: ${name(c)}`}
            onPress={() => {
              setProblem(null);
              setRenaming({ id: c.id, title: customTitle(c.title) ?? "" });
            }}
          />
          <IconButton
            icon={{ ios: "trash", android: "delete", web: "delete" }}
            label={`${t("chatbot.delete")}: ${name(c)}`}
            color={colors.destructive}
            onPress={() => remove(c)}
          />
        </View>
      ),
    );

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingBottom: bottom + spacing.xl }]}
    >
      <View style={styles.head}>
        <AppText variant="heading" weight="600" accessibilityRole="header">
          {t("chatbot.chats")}
        </AppText>
        <AppText tone="muted">{t("mobile.coach.chatsHint")}</AppText>
      </View>
      <Button label={t("chatbot.newChat")} onPress={() => open("new")} />
      {(conversations.data?.length ?? 0) > 7 ? (
        <TextField
          label={t("chatbot.searchChats")}
          placeholder={t("chatbot.searchChats")}
          value={search}
          onChangeText={setSearch}
          returnKeyType="search"
        />
      ) : null}
      <View style={styles.list}>{list}</View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  head: { gap: spacing.xs },
  list: { gap: spacing.xs },
  row: { flexDirection: "row", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth },
  open: {
    flex: 1,
    minHeight: MIN_TOUCH + 12,
    justifyContent: "center",
    gap: 2,
    borderRadius: radius.md,
    paddingHorizontal: spacing.xs,
  },
  rename: { gap: spacing.sm, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth },
});

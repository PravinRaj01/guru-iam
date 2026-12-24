// The Coach tab (MOBILE_PLAN.md §7, the web's AI coach): a bar with the chat's
// name, the conversations sheet, a new chat and "Get help now" (always there);
// the messages; and the message box. It opens the conversation a link asks for
// (a coach check-in), or else the latest. A new chat is made by its first
// message, so opening the tab never leaves empty chats behind.
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { FlatList, KeyboardAvoidingView, Pressable, StyleSheet, View } from "react-native";

import { createConversation, customTitle, type ChatMessage } from "@guru/shared/api/chatService";
import { ApiError } from "@guru/shared/api/client";
import { fill } from "@guru/shared/i18n";

import { AppHeader } from "@/components/app-header";
import { AppText } from "@/components/app-text";
import { IconButton } from "@/components/icon-button";
import { ErrorState, LoadingState } from "@/components/states";
import { dialog } from "@/components/dialog";
import { problemText } from "@/lib/problem";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

import { Composer } from "./composer";
import { Message, Thinking } from "./message";
import { Starters } from "./starters";
import { CONVERSATIONS_KEY, messagesKey, useConversations, useMessages, useSendToCoach } from "./use-coach";

/** What a link (or the sheet) asked for: a conversation id, or "new". */
type Asked = { conversation?: string; at?: string };

export function Coach() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<Asked>();
  const conversations = useConversations();
  const send = useSendToCoach();
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  // A chat picked here (a new one, or one just made) wins until a link asks again.
  const askedKey = `${params.conversation ?? ""}|${params.at ?? ""}`;
  const [choice, setChoice] = useState<{ key: string; id: string | null } | null>(null);

  const list = conversations.data;
  let current: string | null;
  if (choice && choice.key === askedKey) current = choice.id;
  else if (params.conversation === "new") current = null;
  else if (params.conversation && (!list || list.some((c) => c.id === params.conversation)))
    current = params.conversation;
  else current = list?.[0]?.id ?? null;

  const messages = useMessages(current);
  // Deleted in the sheet (or elsewhere) while open here: carry on as a new chat.
  if (current && messages.error instanceof ApiError && messages.error.status === 404) current = null;
  const conversation = list?.find((c) => c.id === current);
  const title = current ? (customTitle(conversation?.title) ?? t("chatbot.untitled")) : t("chatbot.newChat");

  const submit = async (text: string) => {
    const message = text.trim();
    if (!message || sending) return;
    setInput("");
    setSending(true);
    let id = current;
    try {
      if (!id) {
        id = (await createConversation()).id;
        queryClient.setQueryData(messagesKey(id), []); // nothing to load yet
        setChoice({ key: askedKey, id });
        void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
      }
      await send(id, message);
    } catch (error) {
      setInput(message); // nothing was saved: give the text back
      const reason = error instanceof Error && id ? error.message : problemText(error, t, "mobile.coach.unavailable");
      dialog.alert(t("chatbot.notSent"), fill(t("chatbot.notSentHint"), { error: reason }), undefined, {
        tone: "error",
      });
    } finally {
      setSending(false);
    }
  };

  const rows: ChatMessage[] = (current && messages.data) || [];
  let body;
  if (conversations.isPending && !params.conversation) body = <LoadingState />;
  else if (conversations.isError && !list && !current)
    body = <ErrorState onRetry={() => void conversations.refetch()} retrying={conversations.isFetching} />;
  else if (current && messages.isPending) body = <LoadingState />;
  else if (current && messages.isError && !messages.data)
    body = <ErrorState onRetry={() => void messages.refetch()} retrying={messages.isFetching} />;
  else if (rows.length === 0 && !sending)
    body = (
      <FlatList
        data={[]}
        renderItem={() => null}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={<Starters onPick={(message) => void submit(message)} disabled={sending} />}
      />
    );
  else
    body = (
      // Newest at the bottom, where the list starts: the usual chat layout.
      <FlatList
        inverted
        data={[...rows].reverse()}
        keyExtractor={(m) => m.id}
        renderItem={({ item }) => <Message message={item} />}
        ListHeaderComponent={sending ? <Thinking /> : undefined}
        contentContainerStyle={styles.messages}
        keyboardShouldPersistTaps="handled"
      />
    );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AppHeader />
      <View style={[styles.bar, { borderColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("mobile.coach.openChats")}
          accessibilityHint={title}
          onPress={() => router.push("/chats")}
          style={styles.title}
        >
          <SymbolView
            name={{ ios: "bubble.left.and.bubble.right", android: "forum", web: "forum" }}
            size={20}
            tintColor={colors["muted-foreground"]}
          />
          <AppText weight="600" numberOfLines={1} style={styles.flex}>
            {title}
          </AppText>
          <SymbolView
            name={{ ios: "chevron.down", android: "expand_more", web: "expand_more" }}
            size={18}
            tintColor={colors["muted-foreground"]}
          />
        </Pressable>
        <IconButton
          icon={{ ios: "square.and.pencil", android: "edit_square", web: "edit_square" }}
          label={t("chatbot.newChat")}
          disabled={sending || !current}
          onPress={() => setChoice({ key: askedKey, id: null })}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("crisis.open")}
          onPress={() => router.push("/crisis-help")}
          style={({ pressed }) => [
            styles.help,
            {
              borderColor: colors.destructive,
              backgroundColor: pressed ? `${colors.destructive}26` : `${colors.destructive}14`,
            },
          ]}
        >
          <SymbolView
            name={{ ios: "lifepreserver", android: "support", web: "support" }}
            size={18}
            tintColor={colors.destructive}
          />
          <AppText weight="600" style={{ color: colors.destructive }}>
            {t("crisis.short")}
          </AppText>
        </Pressable>
      </View>
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <View style={styles.flex}>{body}</View>
        {!current && rows.length === 0 && list && list.length > 0 ? (
          <AppText variant="caption" tone="muted" style={styles.note}>
            {t("mobile.coach.newHint")}
          </AppText>
        ) : null}
        <Composer value={input} onChange={setInput} onSend={() => void submit(input)} sending={sending} />
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: MIN_TOUCH },
  help: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: MIN_TOUCH - 4,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.lg,
  },
  content: { padding: spacing.lg },
  messages: { padding: spacing.lg, gap: spacing.sm },
  note: { textAlign: "center", paddingHorizontal: spacing.lg, paddingBottom: spacing.xs },
});

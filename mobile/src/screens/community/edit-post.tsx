// Edit your own post (the web's EditMilestoneDialog) as a sheet. The server
// moderates the new text, as it does a new post.
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";

import { editPost } from "@guru/shared/api/communityService";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { TextField } from "@/components/text-field";
import { dialog } from "@/components/dialog";
import { useLanguage } from "@/providers/language-provider";
import { spacing } from "@/theme";

import { crisisPause, FEED_KEY, refusal } from "./use-community";

const MAX = 280;

export function EditPost() {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const { id = "", message: current = "" } = useLocalSearchParams<{ id: string; message?: string }>();
  const [message, setMessage] = useState(current);
  const [saving, setSaving] = useState(false);

  const save = async (crisisOk = false) => {
    const text = message.trim();
    if (!text || saving) return;
    setSaving(true);
    try {
      await editPost(id, text, crisisOk);
      void queryClient.invalidateQueries({ queryKey: FEED_KEY });
      router.back();
    } catch (error) {
      if (crisisPause(error, t, () => save(true))) return;
      const { title, body } = refusal(error, t);
      dialog.alert(title, body, undefined, { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AppText variant="title" weight="700" accessibilityRole="header">
          {t("community.edit.title")}
        </AppText>
        <TextField
          label={t("community.edit.placeholder")}
          accessory={
            <AppText variant="caption" tone="muted">
              {`${message.length}/${MAX}`}
            </AppText>
          }
          value={message}
          onChangeText={(value) => setMessage(value.slice(0, MAX))}
          multiline
          autoFocus
          editable={!saving}
        />
        <View style={styles.buttons}>
          <Button
            variant="outline"
            label={t("common.cancel")}
            disabled={saving}
            onPress={() => router.back()}
            style={styles.flex}
          />
          <Button
            label={t("community.edit.update")}
            loading={saving}
            disabled={!message.trim() || message.trim() === current.trim()}
            onPress={() => void save()}
            style={styles.flex}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg },
  buttons: { flexDirection: "row", gap: spacing.md },
  flex: { flex: 1 },
});

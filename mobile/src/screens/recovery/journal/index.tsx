// The journal in two regions, as the web's (#127): Write (title, text, a voice
// note) and Your entries (search, tone, edit and delete). Entries open from
// the phone's saved copy without signal; saving needs a connection.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { analyzeJournalSentiment } from "@guru/shared/api/aiService";
import {
  createJournalEntry,
  deleteJournalEntry,
  listJournalEntries,
  updateJournalEntry,
  type JournalEntry,
} from "@guru/shared/api/journalService";
import { fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { ErrorState, LoadingState, OfflineNote } from "@/components/states";
import { TextField } from "@/components/text-field";
import { dialog } from "@/components/dialog";
import { tapSaved } from "@/lib/haptics";
import { problemText } from "@/lib/problem";
import { PROFILE_KEY } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { spacing } from "@/theme";

import { EntryItem } from "./entry-item";
import { VoiceNote } from "./voice-note";

export const JOURNAL_KEY = ["journal-entries"] as const;

/** Entries shown at a time; "Show older entries" adds this many more. */
const PAGE = 6;

export function Journal({ onEdit }: { onEdit?: () => void }) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const entries = useQuery({ queryKey: JOURNAL_KEY, queryFn: () => listJournalEntries() });
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [analysing, setAnalysing] = useState<string | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: JOURNAL_KEY });
    // An entry can earn an achievement and XP on the server.
    void queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
  };

  const reset = () => {
    setTitle("");
    setContent("");
    setEditing(null);
    setProblem(null);
  };

  const save = async () => {
    if (!content.trim() || saving) return;
    setProblem(null);
    setSaved(null);
    setSaving(true);
    try {
      const changes = { title: title.trim() || null, content: content.trim() };
      if (editing) await updateJournalEntry(editing.id, changes);
      else await createJournalEntry(changes);
      tapSaved();
      setSaved(t(editing ? "journal.toastUpdated" : "journal.toastSaved"));
      reset();
      refresh();
    } catch (error) {
      setProblem(problemText(error, t, "journal.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const edit = (entry: JournalEntry) => {
    setEditing(entry);
    setTitle(entry.title ?? "");
    setContent(entry.content);
    setProblem(null);
    setSaved(null);
    // The editor is at the top: bring it into view.
    onEdit?.();
  };

  const remove = (entry: JournalEntry) =>
    dialog.alert(t("journal.deleteTitle"), t("journal.deleteDescription"), [
      { text: t("journal.cancel"), style: "cancel" },
      {
        text: t("journal.delete"),
        style: "destructive",
        onPress: async () => {
          try {
            await deleteJournalEntry(entry.id);
            if (editing?.id === entry.id) reset();
            refresh();
          } catch (error) {
            dialog.alert(t("journal.deleteFailed"), problemText(error, t, "auth.somethingWrong"), undefined, {
              tone: "error",
            });
          }
        },
      },
    ]);

  const analyse = async (entry: JournalEntry) => {
    setAnalysing(entry.id);
    try {
      // The server reads the entry itself and saves the tone on it.
      await analyzeJournalSentiment(entry.id);
      await queryClient.invalidateQueries({ queryKey: JOURNAL_KEY });
    } catch (error) {
      dialog.alert(t("journal.analyseFailed"), problemText(error, t, "auth.somethingWrong"), undefined, {
        tone: "error",
      });
    } finally {
      setAnalysing(null);
    }
  };

  const addSpoken = (text: string) => setContent((old) => (old.trim() ? `${old.trimEnd()}\n\n${text}` : text));

  const rows = entries.data ?? [];
  const query = search.trim().toLowerCase();
  const filtered = query
    ? rows.filter((e) => e.title?.toLowerCase().includes(query) || e.content.toLowerCase().includes(query))
    : rows;

  let list;
  if (entries.isPending) list = <LoadingState compact />;
  else if (entries.isError && !entries.data)
    list = <ErrorState onRetry={() => void entries.refetch()} retrying={entries.isFetching} />;
  else if (rows.length === 0)
    list = (
      <View style={styles.empty}>
        <AppText weight="600">{t("journal.noEntries")}</AppText>
        <AppText tone="muted">{t("journal.emptyHint")}</AppText>
      </View>
    );
  else
    list = (
      <View style={styles.list}>
        <TextField
          label={t("journal.search")}
          placeholder={t("journal.search")}
          value={search}
          onChangeText={(value) => {
            setSearch(value);
            setShown(PAGE);
          }}
          returnKeyType="search"
        />
        {filtered.length === 0 ? (
          <AppText tone="muted" style={styles.none}>
            {fill(t("journal.noMatches"), { query: search.trim() })}
          </AppText>
        ) : (
          <View>
            {filtered.slice(0, shown).map((entry) => (
              <EntryItem
                key={entry.id}
                entry={entry}
                analysing={analysing === entry.id}
                busy={analysing !== null}
                onEdit={() => edit(entry)}
                onDelete={() => remove(entry)}
                onAnalyse={() => void analyse(entry)}
              />
            ))}
          </View>
        )}
        {filtered.length > shown ? (
          <Button variant="outline" label={t("journal.showOlder")} onPress={() => setShown(shown + PAGE)} />
        ) : null}
      </View>
    );

  return (
    <>
      <Card
        title={t(editing ? "journal.editTitle" : "journal.writeTitle")}
        hint={t(editing ? "journal.editHint" : "journal.writeHint")}
      >
        <View style={styles.form}>
          <TextField
            label={t("journal.titleLabel")}
            placeholder={t("journal.titlePlaceholder")}
            value={title}
            onChangeText={setTitle}
            editable={!saving}
          />
          <TextField
            label={t("journal.contentLabel")}
            placeholder={t("journal.contentPlaceholder")}
            value={content}
            onChangeText={(value) => {
              setContent(value);
              setSaved(null);
            }}
            multiline
            textAlignVertical="top"
            autoCorrect
            editable={!saving}
            style={styles.content}
          />
          <VoiceNote onText={addSpoken} disabled={saving} />
          {problem ? <FormAlert text={problem} /> : null}
          {saved ? (
            <AppText tone="brand" weight="600" accessibilityLiveRegion="polite">
              {saved}
            </AppText>
          ) : null}
          <Button
            label={t(
              saving
                ? editing
                  ? "journal.updating"
                  : "journal.saving"
                : editing
                  ? "journal.saveChanges"
                  : "journal.save",
            )}
            loading={saving}
            disabled={!content.trim()}
            onPress={() => void save()}
          />
          {editing ? (
            <Button variant="outline" label={t("journal.cancelEdit")} disabled={saving} onPress={reset} />
          ) : null}
        </View>
      </Card>

      <Card title={t("journal.entriesTitle")} hint={t("journal.entriesHint")}>
        {entries.isError && entries.data ? <OfflineNote /> : null}
        {list}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.md },
  content: { minHeight: 140 },
  list: { gap: spacing.md },
  empty: { gap: spacing.xs },
  none: { textAlign: "center", paddingVertical: spacing.lg },
});

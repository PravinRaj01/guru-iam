// One journal entry: its title and tone, when it was written, the text (long
// ones cut to four lines until "Read all"), and edit, delete and tone check.
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import type { JournalEntry } from "@guru/shared/api/journalService";
import { dateLocales, fill } from "@guru/shared/i18n";
import { TONE_KEYS, toneOf } from "@guru/shared/logic/sentiment";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { IconButton } from "@/components/icon-button";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing } from "@/theme";

/** Longer entries are cut to a few lines until "Read all", as on the web. */
const LONG = 280;

export function EntryItem({
  entry,
  analysing,
  busy,
  onEdit,
  onDelete,
  onAnalyse,
}: {
  entry: JournalEntry;
  analysing: boolean;
  /** Another entry is being analysed. */
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onAnalyse: () => void;
}) {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const name = entry.title || t("journal.untitled");
  const long = entry.content.length > LONG;
  const label = entry.sentiment?.label;
  const tone = label ? toneOf(String(label)) : null;
  const toneColor =
    tone === "positive" ? colors.success : tone === "negative" ? colors.destructive : colors["muted-foreground"];
  const when = new Intl.DateTimeFormat(dateLocales[language], {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(entry.created_at));

  return (
    <View style={[styles.item, { borderColor: colors.border }]}>
      <View style={styles.head}>
        <View style={styles.titles}>
          <AppText weight="600">{name}</AppText>
          <View style={styles.meta}>
            <AppText variant="caption" tone="muted">
              {when}
            </AppText>
            {analysing ? (
              <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
                {t("journal.analysing")}
              </AppText>
            ) : tone ? (
              <View style={[styles.badge, { borderColor: toneColor }]}>
                <AppText variant="caption" weight="600" style={{ color: toneColor }}>
                  {t(TONE_KEYS[tone])}
                </AppText>
              </View>
            ) : null}
          </View>
        </View>
        <IconButton
          icon={{ ios: "pencil", android: "edit", web: "edit" }}
          label={fill(t("journal.editAria"), { title: name })}
          onPress={onEdit}
        />
        <IconButton
          icon={{ ios: "trash", android: "delete", web: "delete" }}
          label={fill(t("journal.deleteAria"), { title: name })}
          color={colors.destructive}
          onPress={onDelete}
        />
      </View>

      <AppText numberOfLines={long && !open ? 4 : undefined}>{entry.content}</AppText>

      {long || (!label && !analysing) ? (
        <View style={styles.actions}>
          {long ? (
            <Button
              variant="ghost"
              label={t(open ? "journal.showLess" : "journal.readAll")}
              onPress={() => setOpen(!open)}
              style={styles.small}
            />
          ) : null}
          {!label && !analysing ? (
            <Button
              variant="outline"
              label={t("journal.analyse")}
              accessibilityHint={t("journal.analyseHint")}
              disabled={busy}
              onPress={onAnalyse}
              style={styles.small}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  item: { gap: spacing.sm, paddingVertical: spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
  head: { flexDirection: "row", alignItems: "flex-start", gap: spacing.xs },
  titles: { flex: 1, gap: spacing.xs, paddingTop: spacing.sm },
  meta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  badge: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: 1 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  small: { alignSelf: "flex-start" },
});

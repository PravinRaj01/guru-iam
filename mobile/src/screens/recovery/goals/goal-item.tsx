// One active goal: how far along it is, its dates, a day tracker (each day
// tapped when the member stuck to it) and "Mark as done".
import { addDays, format } from "date-fns";
import { Pressable, StyleSheet, View } from "react-native";

import type { Goal } from "@guru/shared/api/goalsService";
import { dateLocales, fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { IconButton } from "@/components/icon-button";
import { ProgressBar } from "@/components/progress-bar";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

/** The day tracker shows at most this many days, as on the web. */
export const MAX_DAYS = 30;

/** The calendar date of day n (from 1) of a goal, in local time (#21). */
export const dayDate = (startDate: string, n: number) => addDays(new Date(startDate), n - 1);
export const dayKey = (date: Date) => format(date, "yyyy-MM-dd");

export function datesLine(goal: Goal, t: (key: "goals.dates" | "goals.from") => string, locale: string) {
  const f = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" });
  if (goal.start_date && goal.end_date)
    return fill(t("goals.dates"), {
      start: f.format(new Date(goal.start_date)),
      end: f.format(new Date(goal.end_date)),
    });
  if (goal.start_date) return fill(t("goals.from"), { start: f.format(new Date(goal.start_date)) });
  return null;
}

export function GoalItem({
  goal,
  done,
  busy,
  onToggleDay,
  onFinish,
  onEdit,
  onDelete,
}: {
  goal: Goal;
  /** The days ticked off, as yyyy-MM-dd. */
  done: Set<string>;
  busy: boolean;
  onToggleDay: (date: string) => void;
  onFinish: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const target = goal.target_days ?? 0;
  const percent = target ? Math.min(Math.round((done.size / target) * 100), 100) : 0;
  const dates = datesLine(goal, t, dateLocales[language]);
  const dayName = new Intl.DateTimeFormat(dateLocales[language], { weekday: "short", day: "numeric", month: "short" });
  const now = new Date();

  return (
    <View style={[styles.item, { borderColor: colors.border }]}>
      <View style={styles.head}>
        <View style={styles.titles}>
          <AppText weight="600">{goal.title}</AppText>
          {goal.description ? <AppText tone="muted">{goal.description}</AppText> : null}
          <AppText variant="caption" tone="muted">
            {(target ? fill(t("goals.daysDone"), { done: done.size, total: target }) : t("goals.noTarget")) +
              (dates ? ` · ${dates}` : "")}
          </AppText>
        </View>
        <IconButton
          icon={{ ios: "pencil", android: "edit", web: "edit" }}
          label={fill(t("goals.editAria"), { title: goal.title })}
          onPress={onEdit}
        />
        <IconButton
          icon={{ ios: "trash", android: "delete", web: "delete" }}
          label={fill(t("goals.deleteAria"), { title: goal.title })}
          color={colors.destructive}
          onPress={onDelete}
        />
      </View>

      {target ? (
        <View style={styles.progress}>
          <ProgressBar value={percent} max={100} label={fill(t("goals.percent"), { percent })} color={colors.success} />
          <AppText variant="caption" tone="muted">
            {fill(t("goals.percent"), { percent })}
          </AppText>
        </View>
      ) : null}

      {target > 0 && goal.start_date ? (
        <View style={styles.tracker}>
          <AppText variant="caption" tone="muted">
            {t("goals.trackDays")}
          </AppText>
          <View style={styles.days}>
            {Array.from({ length: Math.min(target, MAX_DAYS) }, (_, i) => {
              const n = i + 1;
              const date = dayDate(goal.start_date!, n);
              const key = dayKey(date);
              const isDone = done.has(key);
              const future = date > now;
              return (
                <Pressable
                  key={n}
                  accessibilityRole="checkbox"
                  accessibilityLabel={fill(t("goals.dayAria"), { n, date: dayName.format(date) })}
                  accessibilityState={{ checked: isDone, disabled: future || busy }}
                  disabled={future || busy}
                  onPress={() => onToggleDay(key)}
                  style={[
                    styles.day,
                    { borderColor: isDone ? colors.success : colors.border },
                    isDone && { backgroundColor: colors.success },
                    future && styles.future,
                  ]}
                >
                  <AppText
                    variant="caption"
                    weight="600"
                    style={{ color: isDone ? colors["success-foreground"] : colors.foreground }}
                  >
                    {n}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
          {target > MAX_DAYS ? (
            <AppText variant="caption" tone="muted">
              {t("goals.first30")}
            </AppText>
          ) : null}
        </View>
      ) : null}

      <Button variant="outline" label={t("goals.finish")} onPress={onFinish} disabled={busy} />
    </View>
  );
}

const styles = StyleSheet.create({
  item: { gap: spacing.md, paddingVertical: spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
  head: { flexDirection: "row", alignItems: "flex-start", gap: spacing.xs },
  titles: { flex: 1, gap: spacing.xs, paddingTop: spacing.sm },
  progress: { gap: spacing.xs },
  tracker: { gap: spacing.sm },
  days: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs + 2 },
  day: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderWidth: 1,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  future: { opacity: 0.4 },
});

// A month of check-ins and setbacks (the web's MonthCalendar, #128). Check-in
// days are filled and setback days are outlined with a dot, so the two never
// differ by colour alone. A tapped day's check-ins, journal entries and
// setbacks show under the month.
import { useQuery } from "@tanstack/react-query";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  isSameDay,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { listJournalEntries, type JournalEntry } from "@guru/shared/api/journalService";
import { listCheckIns, type CheckIn, type Relapse } from "@guru/shared/api/recoveryService";
import { dateLocales, fill } from "@guru/shared/i18n";
import { dayKey } from "@guru/shared/logic/dates";
import { moodFor } from "@guru/shared/logic/mood";

import { AppText } from "@/components/app-text";
import { IconButton } from "@/components/icon-button";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

interface Day {
  checkIns: CheckIn[];
  relapses: Relapse[];
  journal: JournalEntry[];
}

export function MonthCalendar({ relapses, now = new Date() }: { relapses: readonly Relapse[]; now?: Date }) {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const locale = dateLocales[language];
  const [month, setMonth] = useState(() => startOfMonth(now));
  const [openDay, setOpenDay] = useState<Date | null>(null);

  const since = startOfMonth(month).toISOString();
  const until = endOfMonth(month).toISOString();
  const monthKey = dayKey(month);

  const { data: checkIns = [] } = useQuery({
    queryKey: ["check-ins", "month", monthKey],
    queryFn: () => listCheckIns({ since, until, order: "asc" }),
  });
  const { data: journal = [] } = useQuery({
    queryKey: ["journal-entries", "month", monthKey],
    queryFn: () => listJournalEntries({ since, until, order: "asc" }),
  });

  const byDay = useMemo(() => {
    const map = new Map<string, Day>();
    const slot = (key: string) => {
      let s = map.get(key);
      if (!s) map.set(key, (s = { checkIns: [], relapses: [], journal: [] }));
      return s;
    };
    for (const c of checkIns) slot(dayKey(new Date(c.created_at))).checkIns.push(c);
    for (const r of relapses) slot(dayKey(new Date(r.relapse_date))).relapses.push(r);
    for (const j of journal) slot(dayKey(new Date(j.created_at))).journal.push(j);
    return map;
  }, [checkIns, relapses, journal]);

  // Monday first, padded to whole weeks so the columns line up.
  const days = eachDayOfInterval({
    start: startOfWeek(month, { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }),
  });
  const weeks = Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
  const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
  const monthFormat = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
  const dayFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" });
  const fullFormat = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" });
  const timeFormat = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
  const atCurrentMonth = isSameMonth(month, now);
  const open = openDay ? byDay.get(dayKey(openDay)) : undefined;

  const go = (next: Date) => {
    setMonth(next);
    setOpenDay(null);
  };

  return (
    <View style={styles.calendar}>
      <View style={styles.nav}>
        <IconButton
          icon={{ ios: "chevron.left", android: "chevron_left", web: "chevron_left" }}
          label={t("progress.prevMonth")}
          onPress={() => go(subMonths(month, 1))}
        />
        <AppText weight="600" accessibilityLiveRegion="polite">
          {monthFormat.format(month)}
        </AppText>
        <IconButton
          icon={{ ios: "chevron.right", android: "chevron_right", web: "chevron_right" }}
          label={t("progress.nextMonth")}
          disabled={atCurrentMonth}
          onPress={() => go(addMonths(month, 1))}
        />
      </View>

      <View style={styles.week} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {days.slice(0, 7).map((d) => (
          <AppText key={d.toISOString()} variant="caption" tone="muted" weight="600" style={styles.weekday}>
            {weekdayFormat.format(d)}
          </AppText>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0].toISOString()} style={styles.week}>
          {week.map((d) => {
            if (!isSameMonth(d, month)) return <View key={d.toISOString()} style={styles.cell} />;
            const info = byDay.get(dayKey(d));
            const checked = !!info?.checkIns.length;
            const relapsed = !!info?.relapses.length;
            const future = d > now;
            const selected = !!openDay && isSameDay(d, openDay);
            const status = [checked && t("progress.legend.checkIn"), relapsed && t("progress.legend.relapse")]
              .filter(Boolean)
              .join(", ");
            return (
              <Pressable
                key={d.toISOString()}
                accessibilityRole="button"
                accessibilityLabel={status ? `${dayFormat.format(d)}: ${status}` : dayFormat.format(d)}
                accessibilityState={{ disabled: future, selected }}
                disabled={future}
                onPress={() => setOpenDay(selected ? null : d)}
                style={[
                  styles.cell,
                  styles.day,
                  { backgroundColor: checked ? colors.success : colors.muted },
                  relapsed && { borderWidth: 2, borderColor: colors.destructive },
                  !relapsed && isToday(d) && !checked && { borderWidth: 1, borderColor: colors.primary },
                  selected && !relapsed && { borderWidth: 2, borderColor: colors.foreground },
                  future && styles.future,
                ]}
              >
                <AppText
                  variant="caption"
                  weight="600"
                  style={{ color: checked ? colors["success-foreground"] : colors.foreground }}
                >
                  {d.getDate()}
                </AppText>
                {relapsed ? <View style={[styles.dot, { backgroundColor: colors.destructive }]} /> : null}
              </Pressable>
            );
          })}
        </View>
      ))}

      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, { backgroundColor: colors.success }]} />
          <AppText variant="caption" tone="muted">
            {t("progress.legend.checkIn")}
          </AppText>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, { borderWidth: 2, borderColor: colors.destructive }]} />
          <AppText variant="caption" tone="muted">
            {t("progress.legend.relapse")}
          </AppText>
        </View>
      </View>

      {openDay ? (
        <View style={[styles.detail, { borderColor: colors.border }]} accessibilityLiveRegion="polite">
          <AppText weight="600" accessibilityRole="header">
            {fullFormat.format(openDay)}
          </AppText>
          {!open ? <AppText tone="muted">{t("progress.noActivity")}</AppText> : null}
          {open?.checkIns.length ? (
            <View style={styles.group}>
              <AppText variant="caption" weight="600">
                {t("progress.day.checkIns")}
              </AppText>
              {open.checkIns.map((c) => {
                const mood = moodFor(c.mood);
                const parts = [
                  mood ? `${mood.emoji} ${t(mood.labelKey)}` : c.mood,
                  c.urge_intensity !== null ? fill(t("progress.day.urge"), { value: c.urge_intensity }) : null,
                  timeFormat.format(new Date(c.created_at)),
                ].filter(Boolean);
                return (
                  <View key={c.id} style={[styles.entry, { backgroundColor: `${colors.success}14` }]}>
                    <AppText weight="500">{parts.join(" · ")}</AppText>
                    {c.notes ? <AppText tone="muted">{c.notes}</AppText> : null}
                  </View>
                );
              })}
            </View>
          ) : null}
          {open?.journal.length ? (
            <View style={styles.group}>
              <AppText variant="caption" weight="600">
                {t("progress.day.journal")}
              </AppText>
              {open.journal.map((j) => (
                <View key={j.id} style={[styles.entry, { backgroundColor: `${colors["chart-3"]}14` }]}>
                  <AppText weight="500">{j.title || t("journal.untitled")}</AppText>
                  <AppText tone="muted" numberOfLines={3}>
                    {j.content}
                  </AppText>
                </View>
              ))}
            </View>
          ) : null}
          {open?.relapses.length ? (
            <View style={styles.group}>
              <AppText variant="caption" weight="600">
                {t("progress.relapsesTitle")}
              </AppText>
              {open.relapses.map((r) => (
                <View key={r.id} style={[styles.entry, { backgroundColor: `${colors.destructive}14` }]}>
                  <AppText tone={r.notes ? "default" : "muted"}>{r.notes || t("progress.legend.relapse")}</AppText>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  calendar: { gap: spacing.xs },
  nav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.xs },
  week: { flexDirection: "row", gap: 4 },
  weekday: { flex: 1, textAlign: "center", paddingBottom: 2 },
  cell: { flex: 1, minHeight: MIN_TOUCH },
  day: { alignItems: "center", justifyContent: "center", borderRadius: radius.sm },
  future: { opacity: 0.4 },
  dot: { position: "absolute", bottom: 4, width: 6, height: 6, borderRadius: 3 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: spacing.lg, marginTop: spacing.sm },
  legendItem: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  legendSwatch: { width: 12, height: 12, borderRadius: 3 },
  detail: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: spacing.sm, paddingTop: spacing.md, gap: spacing.md },
  group: { gap: spacing.xs },
  entry: { borderRadius: radius.md, padding: spacing.md, gap: 2 },
});

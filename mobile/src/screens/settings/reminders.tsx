// Settings → Reminders (#130): notifications on this phone first (they turn
// on or off right away), then what to be reminded of and when, which waits
// for the save and applies to the browser and every phone alike.
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import type { Profile } from "@guru/shared/api/profileService";
import { dateLocales } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { useLanguage } from "@/providers/language-provider";
import { spacing } from "@/theme";

import { Divider, PickerField, SaveRow, SwitchRow, TimeField } from "./parts";
import { PushSettings } from "./push";
import { prefsOf, saveProblem, useSaveProfile } from "./use-save-profile";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

const fromProfile = (p: Profile) => {
  const n = prefsOf(p);
  return {
    daily_reminder: n.daily_reminder ?? true,
    daily_reminder_time: n.daily_reminder_time || "09:00",
    weekly_report: n.weekly_report ?? true,
    weekly_report_day: n.weekly_report_day || "monday",
    weekly_report_time: n.weekly_report_time || "10:00",
    milestone_alerts: n.milestone_alerts ?? true,
    community_updates: n.community_updates ?? true,
  };
};

export function RemindersSettings({ profile }: { profile: Profile }) {
  const { t, language } = useLanguage();
  const save = useSaveProfile();
  const saved = fromProfile(profile);
  const [form, setForm] = useState(saved);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  // 1 January 2024 was a Monday: day names in the member's language.
  const dayName = (index: number) =>
    new Intl.DateTimeFormat(dateLocales[language], { weekday: "long" }).format(new Date(2024, 0, 1 + index));

  const onSave = () => save.mutate({ prefs: form }, { onSuccess: (p) => setForm(fromProfile(p)) });

  return (
    <>
      <PushSettings />
      <Card title={t("settings.reminders")} hint={t("settings.remindersDesc")}>
        <SwitchRow
          label={t("settings.dailyReminder")}
          hint={t("settings.dailyReminderDesc")}
          value={form.daily_reminder}
          onChange={(v) => set("daily_reminder", v)}
        >
          <TimeField
            label={t("settings.reminderTime")}
            value={form.daily_reminder_time}
            onChange={(v) => set("daily_reminder_time", v)}
          />
        </SwitchRow>
        <Divider />
        <SwitchRow
          label={t("settings.weeklyReport")}
          hint={t("settings.weeklyReportDesc")}
          value={form.weekly_report}
          onChange={(v) => set("weekly_report", v)}
        >
          <PickerField
            label={t("settings.reportDay")}
            value={form.weekly_report_day}
            options={DAYS.map((value, i) => ({ value, label: dayName(i) }))}
            onChange={(v) => set("weekly_report_day", v)}
          />
          <TimeField
            label={t("settings.reportTime")}
            value={form.weekly_report_time}
            onChange={(v) => set("weekly_report_time", v)}
          />
        </SwitchRow>
        <Divider />
        <SwitchRow
          label={t("settings.milestoneAlerts")}
          hint={t("settings.milestoneAlertsDesc")}
          value={form.milestone_alerts}
          onChange={(v) => set("milestone_alerts", v)}
        />
        <Divider />
        <SwitchRow
          label={t("settings.communityUpdates")}
          hint={t("settings.communityUpdatesDesc")}
          value={form.community_updates}
          onChange={(v) => set("community_updates", v)}
        />
        {/* The reminders skip quiet hours, which live with the coach's settings. */}
        <View style={styles.quiet}>
          <AppText variant="caption" tone="muted">
            {t("settings.quietNote")}
          </AppText>
          <Button
            variant="ghost"
            label={t("settings.quietLink")}
            onPress={() => router.push({ pathname: "/settings/[section]", params: { section: "coach" } })}
          />
        </View>
        <SaveRow
          label={t("settings.saveReminders")}
          dirty={dirty}
          saving={save.isPending}
          done={save.isSuccess ? t("settings.remindersSaved") : null}
          problem={save.isError ? saveProblem(save.error, t) : null}
          onSave={onSave}
        />
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  quiet: { gap: spacing.xs, alignItems: "flex-start" },
});

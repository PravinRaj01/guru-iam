// Settings → Reminders (#130): push on this device, then what to be reminded
// of and when. Push turns on or off right away; the rest waits for the save.
import { useState } from "react";
import { Link, useLocation } from "react-router";
import { CheckCircle2, Moon } from "lucide-react";
import { Section } from "@/components/blocks/Section";
import { TestNotificationButton } from "@/components/TestNotificationButton";
import { TimePickerWheel } from "@/components/ui/time-picker-wheel";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { dateLocales } from "@guru/shared/i18n";
import type { NotificationPreferences, Profile } from "@guru/shared/api/profileService";
import { Field, SaveRow, SwitchRow } from "./parts";
import { useSaveProfile } from "./useSaveProfile";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

const fromProfile = (p: Profile) => {
  const n = (p.notification_preferences ?? {}) as NotificationPreferences;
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

export function RemindersSection({ profile }: { profile: Profile }) {
  const { t, language } = useLanguage();
  const { pathname } = useLocation();
  const save = useSaveProfile();
  const push = usePushNotifications();
  const saved = fromProfile(profile);
  const [form, setForm] = useState(saved);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  // 1 January 2024 was a Monday: day names in the member's language.
  const dayName = (index: number) =>
    new Intl.DateTimeFormat(dateLocales[language], { weekday: "long" }).format(new Date(2024, 0, 1 + index));

  const onSave = () =>
    save.mutate(
      { prefs: form, done: t("settings.remindersSaved") },
      { onSuccess: (p) => setForm(fromProfile(p)) },
    );

  return (
    <Section title={t("settings.reminders")} description={t("settings.remindersDesc")}>
      <div className="space-y-5">
        <SwitchRow
          id="settings-push"
          label={
            <>
              {t("settings.pushNotifications")}
              {push.isSubscribed && <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden />}
            </>
          }
          hint={push.isSupported ? t("settings.pushHint") : t("settings.pushNotSupported")}
          checked={push.isSubscribed}
          onCheckedChange={() => (push.isSubscribed ? push.unsubscribe() : push.subscribe())}
          disabled={!push.isSupported || push.isLoading}
        />
        {push.isSubscribed && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">{t("settings.pushEnabledMsg")}</p>
            <TestNotificationButton />
          </div>
        )}

        <Separator />

        <SwitchRow
          id="settings-daily"
          label={t("settings.dailyReminder")}
          hint={t("settings.dailyReminderDesc")}
          checked={form.daily_reminder}
          onCheckedChange={(v) => set("daily_reminder", v)}
        >
          <Field label={t("settings.reminderTime")}>
            <TimePickerWheel
              value={form.daily_reminder_time}
              onChange={(v) => set("daily_reminder_time", v)}
              className="w-36"
            />
          </Field>
        </SwitchRow>

        <SwitchRow
          id="settings-weekly"
          label={t("settings.weeklyReport")}
          hint={t("settings.weeklyReportDesc")}
          checked={form.weekly_report}
          onCheckedChange={(v) => set("weekly_report", v)}
        >
          <div className="space-y-1">
            <label htmlFor="settings-weekly-day" className="text-sm font-medium">
              {t("settings.reportDay")}
            </label>
            <Select value={form.weekly_report_day} onValueChange={(v) => set("weekly_report_day", v)}>
              <SelectTrigger id="settings-weekly-day" className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DAYS.map((day, i) => (
                  <SelectItem key={day} value={day}>
                    {dayName(i)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Field label={t("settings.reportTime")}>
            <TimePickerWheel
              value={form.weekly_report_time}
              onChange={(v) => set("weekly_report_time", v)}
              className="w-36"
            />
          </Field>
        </SwitchRow>

        <SwitchRow
          id="settings-milestones"
          label={t("settings.milestoneAlerts")}
          hint={t("settings.milestoneAlertsDesc")}
          checked={form.milestone_alerts}
          onCheckedChange={(v) => set("milestone_alerts", v)}
        />

        <SwitchRow
          id="settings-community"
          label={t("settings.communityUpdates")}
          hint={t("settings.communityUpdatesDesc")}
          checked={form.community_updates}
          onCheckedChange={(v) => set("community_updates", v)}
        />

        {/* The reminders skip quiet hours, which live with the coach's settings. */}
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <Moon className="h-4 w-4 shrink-0" aria-hidden />
          {t("settings.quietNote")}
          <Link
            to={{ pathname, hash: "#coach" }}
            className="font-medium text-primary underline underline-offset-2 hover:text-primary/80"
          >
            {t("settings.quietLink")}
          </Link>
        </p>

        <SaveRow label={t("settings.saveReminders")} dirty={dirty} saving={save.isPending} onSave={onSave} />
      </div>
    </Section>
  );
}

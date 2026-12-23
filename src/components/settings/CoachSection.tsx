// Settings → Coach and check-ins (#130): when the coach may reach out, the
// hours it stays quiet, and the floating chat button. Under it, what the
// coach can do, with the developer view's hidden way in.
import { useState } from "react";
import { MessageCircle, Moon } from "lucide-react";
import { Section } from "@/components/blocks/Section";
import { TimePickerWheel } from "@/components/ui/time-picker-wheel";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { useLanguage } from "@/contexts/LanguageContext";
import type { NotificationPreferences, Profile } from "@guru/shared/api/profileService";
import { Field, SaveRow, SwitchRow } from "./parts";
import { useSaveProfile } from "./useSaveProfile";

const FREQUENCIES = [
  { value: "low", label: "settings.frequency.low" },
  { value: "medium", label: "settings.frequency.medium" },
  { value: "high", label: "settings.frequency.high" },
] as const;

const fromProfile = (p: Profile) => {
  const n = (p.notification_preferences ?? {}) as NotificationPreferences;
  return {
    proactive_enabled: n.proactive_enabled ?? true,
    proactive_frequency: n.proactive_frequency || "medium",
    quiet_hours_enabled: n.quiet_hours_enabled ?? false,
    quiet_hours_start: n.quiet_hours_start || "22:00",
    quiet_hours_end: n.quiet_hours_end || "08:00",
    chat_head_enabled: n.chat_head_enabled ?? true,
  };
};

export function CoachSection({ profile }: { profile: Profile }) {
  const { t } = useLanguage();
  const save = useSaveProfile();
  const saved = fromProfile(profile);
  const [form, setForm] = useState(saved);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const onSave = () =>
    save.mutate({ prefs: form, done: t("settings.coachSaved") }, { onSuccess: (p) => setForm(fromProfile(p)) });

  return (
    <Section title={t("settings.coach")} description={t("settings.coachDesc")}>
      <div className="space-y-5">
        <SwitchRow
          id="settings-proactive"
          label={t("settings.proactive")}
          hint={t("settings.proactiveDesc")}
          checked={form.proactive_enabled}
          onCheckedChange={(v) => set("proactive_enabled", v)}
        >
          <div className="w-full space-y-1 sm:w-auto">
            <label htmlFor="settings-frequency" className="text-sm font-medium">
              {t("settings.frequency")}
            </label>
            <Select value={form.proactive_frequency} onValueChange={(v) => set("proactive_frequency", v)}>
              <SelectTrigger id="settings-frequency" className="w-full sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FREQUENCIES.map((f) => (
                  <SelectItem key={f.value} value={f.value}>
                    {t(f.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </SwitchRow>

        <Separator />

        <SwitchRow
          id="settings-quiet"
          label={
            <>
              <Moon className="h-4 w-4" aria-hidden />
              {t("settings.quietHours")}
            </>
          }
          hint={t("settings.quietHoursDesc")}
          checked={form.quiet_hours_enabled}
          onCheckedChange={(v) => set("quiet_hours_enabled", v)}
        >
          <Field label={t("settings.quietFrom")}>
            <TimePickerWheel value={form.quiet_hours_start} onChange={(v) => set("quiet_hours_start", v)} className="w-36" />
          </Field>
          <Field label={t("settings.quietTo")}>
            <TimePickerWheel value={form.quiet_hours_end} onChange={(v) => set("quiet_hours_end", v)} className="w-36" />
          </Field>
        </SwitchRow>

        <Separator />

        <SwitchRow
          id="settings-chat-head"
          label={
            <>
              <MessageCircle className="h-4 w-4" aria-hidden />
              {t("settings.chatHead")}
            </>
          }
          hint={t("settings.chatHeadDesc")}
          checked={form.chat_head_enabled}
          onCheckedChange={(v) => set("chat_head_enabled", v)}
        />

        <SaveRow label={t("settings.saveCoach")} dirty={dirty} saving={save.isPending} onSave={onSave} />
      </div>
    </Section>
  );
}

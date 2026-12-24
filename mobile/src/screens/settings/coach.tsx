// Settings → Coach and check-ins (#130): when the coach may reach out and the
// hours it stays quiet, then what the coach can do. The web's floating chat
// button and its hidden developer view stay on the web: the app has neither.
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import type { Profile } from "@guru/shared/api/profileService";
import type { TranslationKey } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Card } from "@/components/card";
import { useLanguage } from "@/providers/language-provider";
import { spacing } from "@/theme";

import { Divider, PickerField, SaveRow, SwitchRow, TimeField } from "./parts";
import { prefsOf, saveProblem, useSaveProfile } from "./use-save-profile";

const FREQUENCIES: { value: string; label: TranslationKey }[] = [
  { value: "low", label: "settings.frequency.low" },
  { value: "medium", label: "settings.frequency.medium" },
  { value: "high", label: "settings.frequency.high" },
];

const CAN_DO: { title: TranslationKey; detail: TranslationKey }[] = [
  { title: "settings.canDo.goals", detail: "settings.canDo.goalsDetail" },
  { title: "settings.canDo.checkIns", detail: "settings.canDo.checkInsDetail" },
  { title: "settings.canDo.journal", detail: "settings.canDo.journalDetail" },
  { title: "settings.canDo.coping", detail: "settings.canDo.copingDetail" },
  { title: "settings.canDo.progress", detail: "settings.canDo.progressDetail" },
];

const fromProfile = (p: Profile) => {
  const n = prefsOf(p);
  return {
    proactive_enabled: n.proactive_enabled ?? true,
    proactive_frequency: n.proactive_frequency || "medium",
    quiet_hours_enabled: n.quiet_hours_enabled ?? false,
    quiet_hours_start: n.quiet_hours_start || "22:00",
    quiet_hours_end: n.quiet_hours_end || "08:00",
  };
};

export function CoachSettings({ profile }: { profile: Profile }) {
  const { t } = useLanguage();
  const save = useSaveProfile();
  const saved = fromProfile(profile);
  const [form, setForm] = useState(saved);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const onSave = () => save.mutate({ prefs: form }, { onSuccess: (p) => setForm(fromProfile(p)) });

  return (
    <>
      <Card title={t("settings.coach")} hint={t("settings.coachDesc")}>
        <SwitchRow
          label={t("settings.proactive")}
          hint={t("settings.proactiveDesc")}
          value={form.proactive_enabled}
          onChange={(v) => set("proactive_enabled", v)}
        >
          <PickerField
            label={t("settings.frequency")}
            value={form.proactive_frequency}
            options={FREQUENCIES.map((f) => ({ value: f.value, label: t(f.label) }))}
            onChange={(v) => set("proactive_frequency", v)}
          />
        </SwitchRow>
        <Divider />
        <SwitchRow
          label={t("settings.quietHours")}
          hint={t("settings.quietHoursDesc")}
          value={form.quiet_hours_enabled}
          onChange={(v) => set("quiet_hours_enabled", v)}
        >
          <TimeField
            label={t("settings.quietFrom")}
            value={form.quiet_hours_start}
            onChange={(v) => set("quiet_hours_start", v)}
          />
          <TimeField
            label={t("settings.quietTo")}
            value={form.quiet_hours_end}
            onChange={(v) => set("quiet_hours_end", v)}
          />
        </SwitchRow>
        <SaveRow
          label={t("settings.saveCoach")}
          dirty={dirty}
          saving={save.isPending}
          done={save.isSuccess ? t("settings.coachSaved") : null}
          problem={save.isError ? saveProblem(save.error, t) : null}
          onSave={onSave}
        />
      </Card>

      <Card title={t("settings.canDo")} hint={t("settings.canDoDesc")}>
        <View style={styles.list}>
          {CAN_DO.map((item) => (
            <AppText key={item.title}>
              <AppText weight="600">{t(item.title)}</AppText>
              <AppText tone="muted">{`: ${t(item.detail)}`}</AppText>
            </AppText>
          ))}
        </View>
        <AppText variant="caption" tone="muted">
          {t("settings.canDoNote")}
        </AppText>
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
});

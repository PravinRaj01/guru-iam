// Settings → Profile (#130): the name supporters see, what the member is
// recovering from, and their time zone, which sets when a day starts for the
// streak and when reminders arrive.
import { getCalendars } from "expo-localization";
import { useState } from "react";

import type { Profile } from "@guru/shared/api/profileService";
import type { TranslationKey } from "@guru/shared/i18n";
import { COMMON_TIMEZONES } from "@guru/shared/logic/timezones";

import { Card } from "@/components/card";
import { TextField } from "@/components/text-field";
import { useLanguage } from "@/providers/language-provider";

import { PickerField, SaveRow } from "./parts";
import { prefsOf, saveProblem, useSaveProfile } from "./use-save-profile";

const FOCUS: { value: string; label: TranslationKey }[] = [
  { value: "alcohol", label: "onboarding.addiction.alcohol" },
  { value: "drugs", label: "onboarding.addiction.drugs" },
  { value: "smoking", label: "onboarding.addiction.smoking" },
  { value: "pornography", label: "onboarding.addiction.pornography" },
  { value: "gambling", label: "onboarding.addiction.gambling" },
  { value: "gaming", label: "onboarding.addiction.gaming" },
  { value: "other", label: "onboarding.addiction.other" },
];

/** The phone's own time zone. */
export const phoneZone = () => getCalendars()[0]?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;

const fromProfile = (p: Profile) => ({
  pseudonym: p.pseudonym ?? "",
  addiction_type: p.addiction_type ?? "other",
  timezone: prefsOf(p).timezone || phoneZone(),
});

export function ProfileSettings({ profile }: { profile: Profile }) {
  const { t } = useLanguage();
  const save = useSaveProfile();
  const saved = fromProfile(profile);
  const [form, setForm] = useState(saved);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const detected = phoneZone();

  // A saved or detected zone that isn't in the list still shows as chosen.
  const zones = [...COMMON_TIMEZONES];
  for (const zone of new Set([form.timezone, detected])) {
    if (zone && !zones.some((z) => z.value === zone)) zones.unshift({ value: zone, label: zone.replace(/_/g, " ") });
  }

  const onSave = () =>
    save.mutate(
      {
        changes: { pseudonym: form.pseudonym.trim() || null, addiction_type: form.addiction_type || null },
        prefs: { timezone: form.timezone },
      },
      { onSuccess: (p) => setForm(fromProfile(p)) },
    );

  return (
    <Card title={t("settings.profile")} hint={t("settings.profileDesc")}>
      <TextField
        label={t("settings.displayName")}
        hint={t("settings.displayNameHint")}
        placeholder={t("settings.displayNamePlaceholder")}
        value={form.pseudonym}
        onChangeText={(pseudonym) => setForm({ ...form, pseudonym })}
        autoCapitalize="words"
        maxLength={50}
      />
      <PickerField
        label={t("settings.recoveryFocus")}
        hint={t("settings.recoveryFocusHint")}
        value={form.addiction_type}
        options={FOCUS.map((f) => ({ value: f.value, label: t(f.label) }))}
        onChange={(addiction_type) => setForm({ ...form, addiction_type })}
      />
      <PickerField
        label={t("settings.timezone")}
        hint={`${t("settings.timezoneHint")} ${t("settings.timezoneAuto")} ${detected}`}
        value={form.timezone}
        options={zones}
        onChange={(timezone) => setForm({ ...form, timezone })}
      />
      <SaveRow
        label={t("settings.saveProfile")}
        dirty={dirty}
        saving={save.isPending}
        done={save.isSuccess ? t("settings.profileSaved") : null}
        problem={save.isError ? saveProblem(save.error, t) : null}
        onSave={onSave}
      />
    </Card>
  );
}

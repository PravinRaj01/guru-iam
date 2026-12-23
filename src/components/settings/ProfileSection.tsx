// Settings → Profile (#130): the name supporters see, what the member is
// recovering from, and their time zone, which sets when a day starts for the
// streak and when reminders arrive.
import { useState } from "react";
import { Section } from "@/components/blocks/Section";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from "@/contexts/LanguageContext";
import type { TranslationKey } from "@guru/shared/i18n";
import { COMMON_TIMEZONES } from "@guru/shared/logic/timezones";
import type { NotificationPreferences, Profile } from "@guru/shared/api/profileService";
import { SaveRow } from "./parts";
import { useSaveProfile } from "./useSaveProfile";

const FOCUS: { value: string; label: TranslationKey }[] = [
  { value: "alcohol", label: "onboarding.addiction.alcohol" },
  { value: "drugs", label: "onboarding.addiction.drugs" },
  { value: "smoking", label: "onboarding.addiction.smoking" },
  { value: "pornography", label: "onboarding.addiction.pornography" },
  { value: "gambling", label: "onboarding.addiction.gambling" },
  { value: "gaming", label: "onboarding.addiction.gaming" },
  { value: "other", label: "onboarding.addiction.other" },
];

const detectedZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const fromProfile = (p: Profile) => ({
  pseudonym: p.pseudonym ?? "",
  addiction_type: p.addiction_type ?? "",
  timezone: (p.notification_preferences as NotificationPreferences | null)?.timezone || detectedZone(),
});

export function ProfileSection({ profile }: { profile: Profile }) {
  const { t } = useLanguage();
  const save = useSaveProfile();
  const saved = fromProfile(profile);
  const [form, setForm] = useState(saved);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const detected = detectedZone();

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
        done: t("settings.profileSaved"),
      },
      { onSuccess: (p) => setForm(fromProfile(p)) },
    );

  return (
    <Section title={t("settings.profile")} description={t("settings.profileDesc")}>
      <div className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="settings-name">{t("settings.displayName")}</Label>
          <Input
            id="settings-name"
            placeholder={t("settings.displayNamePlaceholder")}
            value={form.pseudonym}
            onChange={(e) => setForm({ ...form, pseudonym: e.target.value })}
            aria-describedby="settings-name-hint"
          />
          <p id="settings-name-hint" className="text-xs text-muted-foreground">
            {t("settings.displayNameHint")}
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="settings-focus">{t("settings.recoveryFocus")}</Label>
          <Select value={form.addiction_type} onValueChange={(v) => setForm({ ...form, addiction_type: v })}>
            <SelectTrigger id="settings-focus" aria-describedby="settings-focus-hint">
              <SelectValue placeholder={t("settings.recoveryFocusPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              {FOCUS.map((f) => (
                <SelectItem key={f.value} value={f.value}>
                  {t(f.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p id="settings-focus-hint" className="text-xs text-muted-foreground">
            {t("settings.recoveryFocusHint")}
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="settings-timezone">{t("settings.timezone")}</Label>
          <Select value={form.timezone} onValueChange={(v) => setForm({ ...form, timezone: v })}>
            <SelectTrigger id="settings-timezone" aria-describedby="settings-timezone-hint">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-[300px]">
              {zones.map((z) => (
                <SelectItem key={z.value} value={z.value}>
                  {z.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p id="settings-timezone-hint" className="text-xs text-muted-foreground">
            {t("settings.timezoneHint")} {t("settings.timezoneAuto")} {detected}
          </p>
        </div>

        <SaveRow label={t("settings.saveProfile")} dirty={dirty} saving={save.isPending} onSave={onSave} />
      </div>
    </Section>
  );
}

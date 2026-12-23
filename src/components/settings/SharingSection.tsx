// Settings → Sharing and privacy (#130): what supporters can see, whether to
// hear from them, and what the lock screen shows.
import { useState } from "react";
import { EyeOff } from "lucide-react";
import { Section } from "@/components/blocks/Section";
import { Separator } from "@/components/ui/separator";
import { useLanguage } from "@/contexts/LanguageContext";
import type { NotificationPreferences, PrivacySettings, Profile } from "@guru/shared/api/profileService";
import { SaveRow, SwitchRow } from "./parts";
import { useSaveProfile } from "./useSaveProfile";

const fromProfile = (p: Profile) => {
  const privacy = (p.privacy_settings ?? {}) as PrivacySettings;
  const n = (p.notification_preferences ?? {}) as NotificationPreferences;
  return {
    share_journal: privacy.share_journal ?? false,
    share_check_ins: privacy.share_check_ins ?? false,
    share_milestones: privacy.share_milestones ?? true,
    supporter_updates: n.supporter_updates ?? false,
    // On unless turned off: no recovery words on the lock screen by default (#76).
    discreet_notifications: n.discreet_notifications ?? true,
  };
};

export function SharingSection({ profile }: { profile: Profile }) {
  const { t } = useLanguage();
  const save = useSaveProfile();
  const saved = fromProfile(profile);
  const [form, setForm] = useState(saved);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const onSave = () =>
    save.mutate(
      {
        changes: {
          privacy_settings: {
            share_journal: form.share_journal,
            share_check_ins: form.share_check_ins,
            share_milestones: form.share_milestones,
          },
        },
        prefs: { supporter_updates: form.supporter_updates, discreet_notifications: form.discreet_notifications },
        done: t("settings.sharingSaved"),
      },
      { onSuccess: (p) => setForm(fromProfile(p)) },
    );

  return (
    <Section title={t("settings.sharing")} description={t("settings.sharingDesc")}>
      <div className="space-y-5">
        <SwitchRow
          id="settings-share-journal"
          label={t("settings.shareJournal")}
          hint={t("settings.shareJournalDesc")}
          checked={form.share_journal}
          onCheckedChange={(v) => set("share_journal", v)}
        />
        <SwitchRow
          id="settings-share-check-ins"
          label={t("settings.shareCheckIns")}
          hint={t("settings.shareCheckInsDesc")}
          checked={form.share_check_ins}
          onCheckedChange={(v) => set("share_check_ins", v)}
        />
        <SwitchRow
          id="settings-share-milestones"
          label={t("settings.shareMilestones")}
          hint={t("settings.shareMilestonesDesc")}
          checked={form.share_milestones}
          onCheckedChange={(v) => set("share_milestones", v)}
        />
        <SwitchRow
          id="settings-supporter-updates"
          label={t("settings.supporterUpdates")}
          hint={t("settings.supporterUpdatesDesc")}
          checked={form.supporter_updates}
          onCheckedChange={(v) => set("supporter_updates", v)}
        />

        <Separator />

        <SwitchRow
          id="settings-discreet"
          label={
            <>
              <EyeOff className="h-4 w-4" aria-hidden />
              {t("settings.discreet")}
            </>
          }
          hint={t("settings.discreetDesc")}
          checked={form.discreet_notifications}
          onCheckedChange={(v) => set("discreet_notifications", v)}
        />

        <SaveRow label={t("settings.saveSharing")} dirty={dirty} saving={save.isPending} onSave={onSave} />
      </div>
    </Section>
  );
}

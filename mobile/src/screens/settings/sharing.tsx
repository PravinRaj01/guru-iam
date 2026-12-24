// Settings → Sharing and privacy (#130): what supporters can see, whether to
// hear from them and what the lock screen shows (saved to the account), then
// the members blocked in the community (#289), then the app lock, which
// belongs to this phone and applies at once.
import { useState } from "react";

import type { PrivacySettings, Profile } from "@guru/shared/api/profileService";

import { AppText } from "@/components/app-text";
import { Card } from "@/components/card";
import { ChoiceList } from "@/components/choice-list";
import { FormAlert } from "@/components/form-alert";
import { confirmOwner, phoneHasLock, type LockAfter } from "@/lib/app-lock";
import { useLanguage } from "@/providers/language-provider";
import { useLock } from "@/providers/lock-provider";

import { BlockedMembers } from "./blocked-members";
import { Divider, SaveRow, SwitchRow } from "./parts";
import { prefsOf, saveProblem, useSaveProfile } from "./use-save-profile";

const fromProfile = (p: Profile) => {
  const privacy = (p.privacy_settings ?? {}) as PrivacySettings;
  const n = prefsOf(p);
  return {
    share_journal: privacy.share_journal ?? false,
    share_check_ins: privacy.share_check_ins ?? false,
    share_milestones: privacy.share_milestones ?? true,
    supporter_updates: n.supporter_updates ?? false,
    // On unless turned off: no recovery words on the lock screen by default (#76).
    discreet_notifications: n.discreet_notifications ?? true,
  };
};

export function SharingSettings({ profile }: { profile: Profile }) {
  const { t } = useLanguage();
  const save = useSaveProfile();
  const saved = fromProfile(profile);
  const [form, setForm] = useState(saved);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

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
      },
      { onSuccess: (p) => setForm(fromProfile(p)) },
    );

  return (
    <>
      <Card title={t("settings.sharing")} hint={t("settings.sharingDesc")}>
        <SwitchRow
          label={t("settings.shareJournal")}
          hint={t("settings.shareJournalDesc")}
          value={form.share_journal}
          onChange={(v) => set("share_journal", v)}
        />
        <SwitchRow
          label={t("settings.shareCheckIns")}
          hint={t("settings.shareCheckInsDesc")}
          value={form.share_check_ins}
          onChange={(v) => set("share_check_ins", v)}
        />
        <SwitchRow
          label={t("settings.shareMilestones")}
          hint={t("settings.shareMilestonesDesc")}
          value={form.share_milestones}
          onChange={(v) => set("share_milestones", v)}
        />
        <SwitchRow
          label={t("settings.supporterUpdates")}
          hint={t("settings.supporterUpdatesDesc")}
          value={form.supporter_updates}
          onChange={(v) => set("supporter_updates", v)}
        />
        <Divider />
        <SwitchRow
          label={t("settings.discreet")}
          hint={t("settings.discreetDesc")}
          value={form.discreet_notifications}
          onChange={(v) => set("discreet_notifications", v)}
        />
        <SaveRow
          label={t("settings.saveSharing")}
          dirty={dirty}
          saving={save.isPending}
          done={save.isSuccess ? t("settings.sharingSaved") : null}
          problem={save.isError ? saveProblem(save.error, t) : null}
          onSave={onSave}
        />
      </Card>
      <BlockedMembers />
      <AppLockSettings />
    </>
  );
}

function AppLockSettings() {
  const { t } = useLanguage();
  const { setting, setSetting } = useLock();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const toggle = async (on: boolean) => {
    setProblem(null);
    if (!on) {
      setSetting({ ...setting, on: false });
      return;
    }
    setBusy(true);
    try {
      if (!(await phoneHasLock())) {
        setProblem(t("mobile.lock.noScreenLock"));
        return;
      }
      // Proves the lock works before it can keep anyone out.
      if (await confirmOwner(t("mobile.lock.confirm"), t("common.cancel"))) setSetting({ ...setting, on: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t("mobile.lock.title")} hint={t("mobile.lock.hint")}>
      {problem ? <FormAlert text={problem} /> : null}
      <SwitchRow label={t("mobile.lock.switch")} value={setting.on} onChange={(on) => void toggle(on)} disabled={busy}>
        <AppText weight="500">{t("mobile.lock.after")}</AppText>
        <ChoiceList<string>
          label={t("mobile.lock.after")}
          value={String(setting.after)}
          onChange={(after) => setSetting({ ...setting, after: Number(after) as LockAfter })}
          choices={[
            { value: "0", label: t("mobile.lock.immediately") },
            { value: "60", label: t("mobile.lock.oneMinute") },
            { value: "300", label: t("mobile.lock.fiveMinutes") },
          ]}
        />
      </SwitchRow>
    </Card>
  );
}

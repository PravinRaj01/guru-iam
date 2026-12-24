// The Recovery tab's pages as a segmented bar, the web's segmented tabs.
import type { TranslationKey } from "@guru/shared/i18n";

import { Segmented } from "@/components/segmented";
import { RECOVERY_TABS, type RecoveryTab } from "@/lib/sections";
import { useLanguage } from "@/providers/language-provider";

const LABELS: Record<RecoveryTab, TranslationKey> = {
  journal: "nav.journal",
  goals: "nav.goals",
  coping: "nav.copingTools",
};

export function RecoveryTabs({ value, onChange }: { value: RecoveryTab; onChange: (tab: RecoveryTab) => void }) {
  const { t } = useLanguage();
  return (
    <Segmented
      label={t("mobile.recovery.tabs")}
      options={RECOVERY_TABS.map((tab) => ({ value: tab, label: t(LABELS[tab]) }))}
      value={value}
      onChange={onChange}
    />
  );
}

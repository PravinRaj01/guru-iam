// Settings → Appearance: light or dark (or as the phone is) and the app's
// language, both kept on this phone and applied the moment they're chosen.
// The web's background pictures and menu labels belong to the web's layout,
// so they stay there.
import { languageNames, type Language } from "@guru/shared/i18n";

import { Card } from "@/components/card";
import { ChoiceList } from "@/components/choice-list";
import { useLanguage } from "@/providers/language-provider";
import { useTheme, type ThemeMode } from "@/providers/theme-provider";

const LANGUAGES: Language[] = ["en", "ms", "ta"];

export function AppearanceSettings() {
  const { t, language, setLanguage } = useLanguage();
  const { mode, setMode } = useTheme();
  return (
    <>
      <Card title={t("settings.mode")} hint={`${t("settings.appearanceDesc")} ${t("settings.modeHint")}`}>
        <ChoiceList<ThemeMode>
          label={t("settings.mode")}
          value={mode}
          onChange={setMode}
          choices={[
            { value: "system", label: t("settings.mode.system") },
            { value: "light", label: t("settings.mode.light") },
            { value: "dark", label: t("settings.mode.dark") },
          ]}
        />
      </Card>
      <Card title={t("settings.language")} hint={t("settings.languageDesc")}>
        <ChoiceList<Language>
          label={t("settings.language")}
          value={language}
          onChange={setLanguage}
          choices={LANGUAGES.map((value) => ({ value, label: languageNames[value] }))}
        />
      </Card>
    </>
  );
}

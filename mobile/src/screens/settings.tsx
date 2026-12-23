// Settings in M1: appearance and language, each in its own card. The rest of
// the web's settings (reminders, account, coach) arrive in M9.
import { ScrollView, StyleSheet } from "react-native";

import { languageNames, type Language } from "@guru/shared/i18n";

import { Card } from "@/components/card";
import { ChoiceList } from "@/components/choice-list";
import { useLanguage } from "@/providers/language-provider";
import { useTheme, type ThemeMode } from "@/providers/theme-provider";
import { spacing } from "@/theme";

const LANGUAGES: Language[] = ["en", "ms", "ta"];

export function Settings() {
  const { t, language, setLanguage } = useLanguage();
  const { mode, setMode, colors } = useTheme();

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      <Card title={t("settings.appearance")} hint={`${t("settings.appearanceDesc")} ${t("settings.modeHint")}`}>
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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.lg },
});

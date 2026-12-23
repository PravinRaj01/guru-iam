// Settings: appearance, language, notifications on this phone and the account,
// each in its own card. The rest of the web's settings (reminder times, coach,
// deleting the account) arrive in M9.
import { useState } from "react";
import { ScrollView, StyleSheet } from "react-native";

import { languageNames, type Language } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ChoiceList } from "@/components/choice-list";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { useTheme, type ThemeMode } from "@/providers/theme-provider";
import { PushSettings } from "@/screens/settings-push";
import { spacing } from "@/theme";

const LANGUAGES: Language[] = ["en", "ms", "ta"];

export function Settings() {
  const { t, language, setLanguage } = useLanguage();
  const { mode, setMode, colors } = useTheme();
  const { user, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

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
      <PushSettings />
      <Card title={t("settings.account")} hint={t("settings.accountDesc")}>
        {user ? (
          <AppText weight="500" selectable>
            {user.email}
          </AppText>
        ) : null}
        <Button
          label={t("settings.signOut")}
          variant="outline"
          loading={signingOut}
          onPress={async () => {
            setSigningOut(true);
            // The gate goes back to the welcome screen.
            await signOut();
          }}
          style={styles.signOut}
        />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.lg },
  signOut: { marginTop: spacing.sm },
});

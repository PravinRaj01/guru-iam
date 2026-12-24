// An empty chat: what the coach can do, and four starters (the web's quick
// actions, at most four so the choice stays quick).
import { StyleSheet, View } from "react-native";

import type { TranslationKey } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { useLanguage } from "@/providers/language-provider";
import { spacing } from "@/theme";

const STARTERS: { label: TranslationKey; message: TranslationKey }[] = [
  { label: "chatbot.qa.struggling", message: "chatbot.qa.strugglingMsg" },
  { label: "chatbot.qa.howAmIDoing", message: "chatbot.qa.howAmIDoingMsg" },
  { label: "chatbot.qa.setGoal", message: "chatbot.qa.setGoalMsg" },
  { label: "chatbot.qa.journalInsights", message: "chatbot.qa.journalInsightsMsg" },
];

export function Starters({ onPick, disabled }: { onPick: (message: string) => void; disabled: boolean }) {
  const { t } = useLanguage();
  return (
    <Card title={t("chatbot.welcomeFull")} hint={t("chatbot.welcomeCoach")}>
      <View style={styles.list}>
        {STARTERS.map((starter) => (
          <Button
            key={starter.label}
            variant="outline"
            label={t(starter.label)}
            disabled={disabled}
            onPress={() => onPick(t(starter.message))}
          />
        ))}
      </View>
      <AppText variant="caption" tone="muted">
        {t("chatbot.welcomeFullDesc")}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
});

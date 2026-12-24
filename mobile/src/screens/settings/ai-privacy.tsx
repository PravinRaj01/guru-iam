// Settings → AI, first region (AI_PLAN.md §9a, as the web's AiPrivacyCard):
// who answers, what the shared models receive, what is removed first, and
// what each provider's terms say. Keep it in step with the web's card.
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { SymbolView } from "expo-symbols";

import type { TranslationKey } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

const SENT: [TranslationKey, TranslationKey][] = [
  ["aiPrivacy.sent.coach", "aiPrivacy.sent.coachWhat"],
  ["aiPrivacy.sent.journal", "aiPrivacy.sent.journalWhat"],
  ["aiPrivacy.sent.motivation", "aiPrivacy.sent.motivationWhat"],
  ["aiPrivacy.sent.wearables", "aiPrivacy.sent.wearablesWhat"],
  ["aiPrivacy.sent.checkIns", "aiPrivacy.sent.checkInsWhat"],
  ["aiPrivacy.sent.community", "aiPrivacy.sent.communityWhat"],
  ["aiPrivacy.sent.voice", "aiPrivacy.sent.voiceWhat"],
];

const REMOVED: TranslationKey[] = [
  "aiPrivacy.removed1",
  "aiPrivacy.removed2",
  "aiPrivacy.removed3",
  "aiPrivacy.removed4",
];

// The web's list, checked 2026-12-17. Brand names stay as they are.
const TERMS: { name: string; nameKey?: TranslationKey; says: TranslationKey; href: string }[] = [
  {
    name: "Google Gemini",
    nameKey: "aiPrivacy.terms.gemini",
    says: "aiPrivacy.terms.geminiSays",
    href: "https://aistudio.google.com/docs/terms",
  },
  { name: "Groq", says: "aiPrivacy.terms.groqSays", href: "https://console.groq.com/docs/your-data" },
  { name: "SEA-LION", says: "aiPrivacy.terms.sealionSays", href: "https://sea-lion.ai/terms-of-use" },
];

function Region({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.region}>
      <AppText weight="600" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
}

export function AiPrivacy() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const [termsOpen, setTermsOpen] = useState(false);
  // The own-model card sits right under this one: the link's words, without a link.
  const [beforeLink, afterLink = ""] = t("aiPrivacy.ownModel").split("{link}");

  return (
    <Card title={t("aiPrivacy.title")} hint={t("aiPrivacy.desc")}>
      <Region title={t("aiPrivacy.whoAnswers")}>
        <AppText tone="muted">{t("aiPrivacy.whoAnswers1")}</AppText>
        <AppText tone="muted">{t("aiPrivacy.whoAnswers2")}</AppText>
      </Region>

      <Region title={t("aiPrivacy.sends")}>
        {SENT.map(([part, what]) => (
          <AppText key={part}>
            <AppText weight="600">{`${t(part)}: `}</AppText>
            <AppText tone="muted">{`${t(what)}.`}</AppText>
          </AppText>
        ))}
        <AppText tone="muted">{t("aiPrivacy.neverSent")}</AppText>
      </Region>

      <Region title={t("aiPrivacy.removed")}>
        {REMOVED.map((key) => (
          <AppText key={key} tone="muted">{`•  ${t(key)}`}</AppText>
        ))}
      </Region>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: termsOpen }}
        onPress={() => setTermsOpen(!termsOpen)}
        style={styles.toggle}
      >
        <AppText weight="600" style={styles.flex}>
          {t("aiPrivacy.terms")}
        </AppText>
        <SymbolView
          name={
            termsOpen
              ? { ios: "chevron.up", android: "expand_less", web: "expand_less" }
              : { ios: "chevron.down", android: "expand_more", web: "expand_more" }
          }
          size={18}
          tintColor={colors["muted-foreground"]}
        />
      </Pressable>
      {termsOpen ? (
        <View style={styles.region}>
          {TERMS.map((term) => (
            <View key={term.href} style={styles.term}>
              <AppText weight="600">{term.nameKey ? t(term.nameKey) : term.name}</AppText>
              <AppText tone="muted">{t(term.says)}</AppText>
              <Button
                variant="ghost"
                label={t("aiPrivacy.readTerms")}
                accessibilityHint={term.name}
                onPress={() => void WebBrowser.openBrowserAsync(term.href)}
                style={styles.start}
              />
            </View>
          ))}
          <AppText variant="caption" tone="muted">
            {t("aiPrivacy.checked")}
          </AppText>
        </View>
      ) : null}

      <View style={[styles.note, { borderColor: `${colors.primary}4d`, backgroundColor: `${colors.primary}0d` }]}>
        <AppText>
          {beforeLink}
          <AppText weight="600" tone="primary">
            {t("aiPrivacy.ownModelLink")}
          </AppText>
          {afterLink}
        </AppText>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  start: { alignSelf: "flex-start" },
  region: { gap: spacing.xs },
  term: { gap: 2 },
  toggle: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: MIN_TOUCH },
  note: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md },
});

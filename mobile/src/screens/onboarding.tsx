// Onboarding (the web's two steps, #131): what the member is recovering from,
// then the day they started, which the streak counts from. "Step N of 2" and a
// bar show what's left.
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { updateMyProfile } from "@guru/shared/api/profileService";
import { dateLocales, type TranslationKey } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { Stepper } from "@/components/stepper";
import { authProblem } from "@/lib/auth-errors";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

export const ADDICTION_TYPES: { value: string; label: TranslationKey; sf: SFSymbol; md: AndroidSymbol }[] = [
  { value: "alcohol", label: "onboarding.addiction.alcohol", sf: "wineglass", md: "wine_bar" },
  { value: "drugs", label: "onboarding.addiction.drugs", sf: "pills", md: "medication" },
  { value: "smoking", label: "onboarding.addiction.smoking", sf: "smoke", md: "smoking_rooms" },
  { value: "pornography", label: "onboarding.addiction.pornography", sf: "play.rectangle", md: "smart_display" },
  { value: "gambling", label: "onboarding.addiction.gambling", sf: "dice", md: "casino" },
  { value: "gaming", label: "onboarding.addiction.gaming", sf: "gamecontroller", md: "sports_esports" },
  { value: "other", label: "onboarding.addiction.other", sf: "questionmark.circle", md: "help" },
];

const STEPS: { name: TranslationKey; title: TranslationKey; hint: TranslationKey }[] = [
  { name: "onboarding.step1", title: "onboarding.welcome", hint: "onboarding.selectType" },
  { name: "onboarding.step2", title: "onboarding.whenStart", hint: "onboarding.selectDate" },
];

export function Onboarding() {
  const { t, language } = useLanguage();
  const { colors, scheme } = useTheme();
  const { user, finishOnboarding, signOut } = useAuth();
  const { top, bottom } = useSafeAreaInsets();
  const [step, setStep] = useState(1);
  const [addiction, setAddiction] = useState<string | null>(null);
  const [startDate, setStartDate] = useState(() => new Date());
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<TranslationKey | null>(null);

  const current = STEPS[step - 1];

  const complete = async () => {
    if (!addiction) return;
    setSaving(true);
    setProblem(null);
    try {
      const profile = await updateMyProfile({
        addiction_type: addiction,
        sobriety_start_date: startDate.toISOString(),
        onboarding_completed: true,
      });
      // The gate takes them to Today.
      finishOnboarding(profile);
    } catch (error) {
      const found = authProblem(error, "signIn");
      setProblem("form" in found && found.form !== "auth.wrongCredentials" ? found.form : "onboarding.failed");
      setSaving(false);
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingTop: top + spacing.lg, paddingBottom: bottom + spacing.xl }]}
    >
      {user?.needs_email_confirmation ? (
        <View style={[styles.note, { backgroundColor: `${colors.success}1a`, borderColor: colors.success }]}>
          <SymbolView name={{ ios: "envelope", android: "mail", web: "mail" }} size={18} tintColor={colors.success} />
          <AppText style={styles.noteText}>{t("auth.accountCreatedCheckEmail")}</AppText>
        </View>
      ) : null}
      <Card>
        <Stepper current={step} total={STEPS.length} label={t(current.name)} />
        <AppText variant="title" weight="700" accessibilityRole="header" style={styles.title}>
          {t(current.title)}
        </AppText>
        <AppText tone="muted">{t(current.hint)}</AppText>

        {step === 1 ? (
          <View accessibilityRole="radiogroup" accessibilityLabel={t(current.title)} style={styles.grid}>
            {ADDICTION_TYPES.map((type) => {
              const selected = addiction === type.value;
              return (
                <Pressable
                  key={type.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={t(type.label)}
                  onPress={() => setAddiction(type.value)}
                  style={({ pressed }) => [
                    styles.option,
                    // Seven options: "Other" fills the last row.
                    type.value === "other" && styles.wide,
                    {
                      borderColor: selected ? colors.primary : colors.border,
                      backgroundColor: selected ? `${colors.primary}1a` : pressed ? colors.muted : colors.card,
                    },
                  ]}
                >
                  <SymbolView
                    name={{ ios: type.sf, android: type.md, web: type.md }}
                    size={28}
                    tintColor={selected ? colors.brand : colors.foreground}
                  />
                  <AppText weight="500" style={styles.optionLabel}>
                    {t(type.label)}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={styles.date}>
            <AppText weight="500">{t("onboarding.sobrietyDate")}</AppText>
            <DateTimePicker
              value={startDate}
              mode="date"
              display="inline"
              maximumDate={new Date()}
              locale={dateLocales[language].replace("-", "_")}
              themeVariant={scheme}
              accentColor={colors.primary}
              onValueChange={(_, date) => setStartDate(date)}
            />
            <AppText variant="caption" tone="muted">
              {t("onboarding.dateHint")}
            </AppText>
          </View>
        )}

        {problem ? <FormAlert text={t(problem)} /> : null}

        <View style={[styles.actions, { borderTopColor: colors.border }]}>
          {step === 1 ? (
            <Button label={t("onboarding.continue")} disabled={!addiction} onPress={() => setStep(2)} />
          ) : (
            <>
              <Button
                label={t(saving ? "onboarding.settingUp" : "onboarding.complete")}
                loading={saving}
                onPress={complete}
              />
              <Button label={t("onboarding.back")} variant="ghost" disabled={saving} onPress={() => setStep(1)} />
            </>
          )}
        </View>
      </Card>
      <Button label={t("settings.signOut")} variant="ghost" onPress={() => void signOut()} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, gap: spacing.md, flexGrow: 1, justifyContent: "center" },
  title: { marginTop: spacing.md },
  note: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", borderWidth: 1, borderRadius: radius.md, padding: spacing.md },
  noteText: { flex: 1 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md, marginTop: spacing.md },
  option: {
    flexBasis: "47%",
    flexGrow: 1,
    minHeight: MIN_TOUCH * 2,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 2,
    borderRadius: radius.md,
  },
  wide: { flexBasis: "100%" },
  optionLabel: { textAlign: "center" },
  date: { gap: spacing.sm, marginTop: spacing.md },
  actions: { gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.lg, marginTop: spacing.md },
});

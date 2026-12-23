// The daily check-in in three short steps, as on the web (#127): mood, urges,
// then notes and save. Saving gives a light tap and goes back to Today, which
// refreshes. Saving needs a connection, and says so when there isn't one.
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { ApiError } from "@guru/shared/api/client";
import { createCheckIn } from "@guru/shared/api/recoveryService";
import { fill, type TranslationKey } from "@guru/shared/i18n";
import { moodFor } from "@guru/shared/logic/mood";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { FormFrame } from "@/components/form-frame";
import { Stepper } from "@/components/stepper";
import { TextField } from "@/components/text-field";
import { tapSaved } from "@/lib/haptics";
import { PROFILE_KEY } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing } from "@/theme";

import { TODAY_KEYS } from "../today/use-today";

import { LevelSlider } from "./level-slider";
import { MoodChoices } from "./mood-choices";

const STEPS: TranslationKey[] = ["checkIn.step.mood", "checkIn.step.urge", "checkIn.step.notes"];
const HINTS: TranslationKey[] = ["checkIn.moodHint", "checkIn.urgeHint", "checkIn.notesHint"];

export function CheckIn() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(1);
  const [mood, setMood] = useState<string | null>(null);
  const [urge, setUrge] = useState(0);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const chosen = moodFor(mood);

  const save = async () => {
    if (!mood || saving) return;
    setProblem(null);
    setSaving(true);
    try {
      // The server saves it and works out the streak and XP (#35).
      await createCheckIn({ mood, urge_intensity: urge, notes: notes.trim() || null });
      tapSaved();
      // Today reads these; it refetches them when it shows again.
      void queryClient.invalidateQueries({ queryKey: TODAY_KEYS.checkIns });
      void queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
      if (router.canGoBack()) router.back();
      else router.replace("/");
    } catch (error) {
      setProblem(error instanceof ApiError ? "auth.somethingWrong" : "mobile.needsConnection");
      setSaving(false);
    }
  };

  return (
    <FormFrame>
      <Card title={t("checkIn.flowTitle")}>
        <View style={styles.flow}>
          <Stepper current={step} total={STEPS.length} label={t(STEPS[step - 1])} />
          <AppText tone="muted">{t(HINTS[step - 1])}</AppText>

          {step === 1 ? <MoodChoices value={mood} onChange={setMood} /> : null}

          {step === 2 ? (
            <View style={styles.urge}>
              <View style={styles.urgeHead}>
                <AppText weight="600" style={styles.flex}>
                  {t("checkIn.urgeIntensity")}
                </AppText>
                <AppText variant="title" weight="700" tone="brand" accessibilityLiveRegion="polite">
                  {`${urge}/10`}
                </AppText>
              </View>
              <LevelSlider value={urge} onChange={setUrge} min={0} max={10} />
              <View style={styles.ends}>
                <AppText variant="caption" tone="muted">{`0 · ${t("checkIn.none")}`}</AppText>
                <AppText variant="caption" tone="muted">{`10 · ${t("checkIn.extreme")}`}</AppText>
              </View>
            </View>
          ) : null}

          {step === 3 ? (
            <View style={styles.notes}>
              {chosen ? (
                <View style={[styles.summary, { backgroundColor: colors.muted }]}>
                  <AppText>{`${chosen.emoji}  ${fill(t("checkIn.summary"), { mood: t(chosen.labelKey), urge })}`}</AppText>
                </View>
              ) : null}
              <TextField
                label={t("checkIn.notes")}
                placeholder={t("checkIn.notesPlaceholder")}
                value={notes}
                onChangeText={setNotes}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                editable={!saving}
                style={styles.notesInput}
              />
            </View>
          ) : null}

          {problem ? <FormAlert text={t(problem)} /> : null}

          <View style={[styles.footer, { borderColor: colors.border }]}>
            {step === 1 ? (
              <>
                {!mood ? (
                  <AppText variant="caption" tone="muted">
                    {t("checkIn.pickMoodFirst")}
                  </AppText>
                ) : null}
                <Button label={t("checkIn.nextUrge")} disabled={!mood} onPress={() => setStep(2)} />
              </>
            ) : null}
            {step === 2 ? <Button label={t("checkIn.nextNotes")} onPress={() => setStep(3)} /> : null}
            {step === 3 ? (
              <Button label={t(saving ? "checkIn.saving" : "checkIn.saveAndReturn")} loading={saving} onPress={save} />
            ) : null}
            {step > 1 ? (
              <Button variant="outline" label={t("common.back")} disabled={saving} onPress={() => setStep(step - 1)} />
            ) : null}
          </View>
        </View>
      </Card>
    </FormFrame>
  );
}

const styles = StyleSheet.create({
  flow: { gap: spacing.lg, marginTop: spacing.xs },
  urge: { gap: spacing.md },
  urgeHead: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  flex: { flex: 1 },
  ends: { flexDirection: "row", justifyContent: "space-between" },
  notes: { gap: spacing.md },
  summary: { borderRadius: radius.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  notesInput: { minHeight: 96 },
  footer: { gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.lg },
});

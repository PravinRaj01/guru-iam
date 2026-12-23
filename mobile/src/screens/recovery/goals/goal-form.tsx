// Add or change a goal: a title, an optional reason and how long it runs.
// A new goal starts today; a changed one keeps its start date.
import { addDays, startOfDay } from "date-fns";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { Goal } from "@guru/shared/api/goalsService";
import { fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { FormAlert } from "@/components/form-alert";
import { TextField } from "@/components/text-field";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

/** Lengths to pick from; null is "no end date". */
const LENGTHS: (number | null)[] = [null, 7, 14, 30, 60, 90];

export interface GoalFields {
  title: string;
  description: string | null;
  target_days: number | null;
  start_date: string | null;
  end_date: string | null;
}

export function goalFields(title: string, description: string, days: number | null, existing: Goal | null): GoalFields {
  const start = existing?.start_date ? new Date(existing.start_date) : startOfDay(new Date());
  return {
    title: title.trim(),
    description: description.trim() || null,
    target_days: days,
    start_date: days ? start.toISOString() : (existing?.start_date ?? null),
    end_date: days ? addDays(start, days).toISOString() : null,
  };
}

export function GoalForm({
  goal,
  saving,
  problem,
  onSave,
  onCancel,
}: {
  /** The goal being changed, or null for a new one. */
  goal: Goal | null;
  saving: boolean;
  problem: string | null;
  onSave: (fields: GoalFields) => void;
  onCancel: () => void;
}) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const [title, setTitle] = useState(goal?.title ?? "");
  const [description, setDescription] = useState(goal?.description ?? "");
  const [days, setDays] = useState<number | null>(goal?.target_days ?? null);
  const lengths = days !== null && !LENGTHS.includes(days) ? [...LENGTHS, days] : LENGTHS;

  return (
    <View style={styles.form}>
      <TextField
        label={t("goals.goalTitle")}
        placeholder={t("goals.goalTitlePlaceholder")}
        value={title}
        onChangeText={setTitle}
        editable={!saving}
        autoCorrect
      />
      <TextField
        label={t("goals.description")}
        placeholder={t("goals.descriptionPlaceholder")}
        value={description}
        onChangeText={setDescription}
        editable={!saving}
        multiline
        textAlignVertical="top"
        autoCorrect
        style={styles.description}
      />
      <View style={styles.lengths}>
        <AppText weight="500">{t("mobile.goals.length")}</AppText>
        <View accessibilityRole="radiogroup" accessibilityLabel={t("mobile.goals.length")} style={styles.chips}>
          {lengths.map((value) => {
            const selected = value === days;
            return (
              <Pressable
                key={value ?? "none"}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: saving }}
                disabled={saving}
                onPress={() => setDays(value)}
                style={[
                  styles.chip,
                  { borderColor: selected ? colors.primary : colors.border },
                  selected && { backgroundColor: colors.primary },
                ]}
              >
                <AppText weight="600" style={{ color: selected ? colors["primary-foreground"] : colors.foreground }}>
                  {value ? fill(t("mobile.goals.days"), { days: value }) : t("mobile.goals.noEnd")}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        <AppText variant="caption" tone="muted">
          {t(goal?.start_date ? "mobile.goals.lengthHintEdit" : "mobile.goals.lengthHint")}
        </AppText>
      </View>
      {problem ? <FormAlert text={problem} /> : null}
      <Button
        label={t(saving ? (goal ? "goals.updating" : "goals.creating") : goal ? "goals.saveChanges" : "goals.saveGoal")}
        loading={saving}
        disabled={!title.trim()}
        onPress={() => onSave(goalFields(title, description, days, goal))}
      />
      <Button variant="outline" label={t("common.cancel")} disabled={saving} onPress={onCancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.md },
  description: { minHeight: 72 },
  lengths: { gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    minHeight: MIN_TOUCH,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
  },
});

// Goals in three regions, as the web's (#127): Active goals (progress and a
// day tracker), Add a goal (closed until asked) and Completed (closed until
// asked). A goal is changed in place, where it sits in the list. Reaching a
// goal gives the system's success tap.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  completeGoalDay,
  createGoal,
  deleteGoal,
  listGoalCompletions,
  listGoals,
  undoGoalDay,
  updateGoal,
  type Goal,
} from "@guru/shared/api/goalsService";
import { fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { IconButton } from "@/components/icon-button";
import { ErrorState, LoadingState } from "@/components/states";
import { dialog } from "@/components/dialog";
import { tapSaved, tapSuccess } from "@/lib/haptics";
import { problemText } from "@/lib/problem";
import { PROFILE_KEY } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

import { TODAY_KEYS } from "../../today/use-today";

import { GoalForm, type GoalFields } from "./goal-form";
import { GoalItem } from "./goal-item";

export function Goals() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  // The same keys as Today's, so both share one copy and Today's plan updates.
  const goals = useQuery({ queryKey: TODAY_KEYS.goals, queryFn: listGoals });
  const completions = useQuery({ queryKey: TODAY_KEYS.completions, queryFn: listGoalCompletions });
  const [form, setForm] = useState<{ goal: Goal | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [showCompleted, setShowCompleted] = useState(false);

  const rows = goals.data ?? [];
  const active = rows.filter((g) => !g.completed);
  const completed = rows.filter((g) => g.completed);
  const doneDays = new Map<string, Set<string>>();
  for (const c of completions.data ?? []) {
    if (!doneDays.has(c.goal_id)) doneDays.set(c.goal_id, new Set());
    doneDays.get(c.goal_id)!.add(c.completion_date);
  }

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: TODAY_KEYS.goals });
    void queryClient.invalidateQueries({ queryKey: TODAY_KEYS.completions });
    // A finished goal can earn an achievement and XP on the server.
    void queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
  };

  const fail = (error: unknown) =>
    dialog.alert(t("goals.actionFailed"), problemText(error, t, "auth.somethingWrong"), undefined, { tone: "error" });

  /** Runs a change to one goal, with that goal's controls off meanwhile. */
  const act = async (goal: Goal, action: () => Promise<unknown>, after?: () => void) => {
    setBusy(goal.id);
    try {
      await action();
      after?.();
      refresh();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  };

  const openForm = (goal: Goal | null) => {
    setProblem(null);
    setStatus(null);
    setForm({ goal });
  };

  const save = async (fields: GoalFields) => {
    setSaving(true);
    setProblem(null);
    try {
      if (form?.goal) await updateGoal(form.goal.id, fields);
      else await createGoal(fields);
      tapSaved();
      setStatus(t(form?.goal ? "goals.toastUpdated" : "goals.toastCreated"));
      setForm(null);
      refresh();
    } catch (error) {
      setProblem(problemText(error, t, "goals.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const remove = (goal: Goal) =>
    dialog.alert(t("goals.deleteTitle"), t("goals.deleteDescription"), [
      { text: t("goals.cancel"), style: "cancel" },
      {
        text: t("goals.delete"),
        style: "destructive",
        onPress: () =>
          void act(
            goal,
            () => deleteGoal(goal.id),
            () => {
              if (form?.goal?.id === goal.id) setForm(null);
            },
          ),
      },
    ]);

  const finish = (goal: Goal) =>
    act(
      goal,
      () => updateGoal(goal.id, { completed: true }),
      () => {
        tapSuccess();
        setStatus(t("goals.toastDone"));
      },
    );

  const reopen = (goal: Goal) =>
    act(
      goal,
      () => updateGoal(goal.id, { completed: false }),
      () => setStatus(t("goals.toastReopened")),
    );

  const toggleDay = (goal: Goal, date: string) =>
    act(goal, () => (doneDays.get(goal.id)?.has(date) ? undoGoalDay(goal.id, date) : completeGoalDay(goal.id, date)));

  const goalForm = form ? (
    <GoalForm
      key={form.goal?.id ?? "new"}
      goal={form.goal}
      saving={saving}
      problem={problem}
      onSave={(fields) => void save(fields)}
      onCancel={() => setForm(null)}
    />
  ) : null;

  let activeList;
  if (goals.isPending || completions.isPending) activeList = <LoadingState compact />;
  else if (goals.isError && !goals.data)
    activeList = <ErrorState onRetry={() => void goals.refetch()} retrying={goals.isFetching} />;
  else if (active.length === 0)
    activeList = (
      <View style={styles.empty}>
        <AppText weight="600">{t("goals.noActive")}</AppText>
        <AppText tone="muted">{t("goals.noActiveHint")}</AppText>
      </View>
    );
  else
    activeList = (
      <View>
        {active.map((goal) =>
          form?.goal?.id === goal.id ? (
            <View key={goal.id} style={[styles.editing, { borderColor: colors.border }]}>
              <AppText weight="600" accessibilityRole="header">
                {t("goals.editGoal")}
              </AppText>
              <AppText tone="muted">{t("goals.editHint")}</AppText>
              {goalForm}
            </View>
          ) : (
            <GoalItem
              key={goal.id}
              goal={goal}
              done={doneDays.get(goal.id) ?? new Set()}
              busy={busy === goal.id}
              onToggleDay={(date) => void toggleDay(goal, date)}
              onFinish={() => void finish(goal)}
              onEdit={() => openForm(goal)}
              onDelete={() => remove(goal)}
            />
          ),
        )}
      </View>
    );

  return (
    <>
      <Card title={t("goals.activeTitle")} hint={t("goals.activeHint")}>
        {status ? (
          <AppText tone="brand" weight="600" accessibilityLiveRegion="polite">
            {status}
          </AppText>
        ) : null}
        {activeList}
      </Card>

      <Card title={t("goals.addTitle")} hint={t("goals.addHint")}>
        {form && !form.goal ? goalForm : <Button label={t("goals.showForm")} onPress={() => openForm(null)} />}
      </Card>

      {completed.length > 0 ? (
        <Card title={t("goals.completed")} hint={t("goals.completedHint")}>
          {showCompleted
            ? completed.map((goal) => (
                <View key={goal.id} style={[styles.done, { borderColor: colors.border }]}>
                  <View style={styles.doneHead}>
                    <AppText weight="600" style={styles.doneTitle}>
                      {goal.title}
                    </AppText>
                    <IconButton
                      icon={{ ios: "trash", android: "delete", web: "delete" }}
                      label={fill(t("goals.deleteAria"), { title: goal.title })}
                      color={colors.destructive}
                      onPress={() => remove(goal)}
                    />
                  </View>
                  <View style={styles.doneActions}>
                    <Button
                      variant="ghost"
                      label={t("goals.reopen")}
                      disabled={busy === goal.id}
                      onPress={() => void reopen(goal)}
                    />
                    <Button
                      variant="ghost"
                      label={t("goals.shareToCommunity")}
                      onPress={() => router.push({ pathname: "/share-milestone", params: { goal: goal.title } })}
                    />
                  </View>
                </View>
              ))
            : null}
          <Button
            variant="outline"
            label={
              showCompleted ? t("goals.hideCompleted") : fill(t("goals.showCompleted"), { count: completed.length })
            }
            onPress={() => setShowCompleted(!showCompleted)}
          />
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  empty: { gap: spacing.xs },
  editing: { gap: spacing.sm, paddingVertical: spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
  done: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: spacing.xs },
  doneHead: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  doneTitle: { flex: 1 },
  doneActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
});

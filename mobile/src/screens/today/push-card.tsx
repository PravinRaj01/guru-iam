// Asks once, on Today, whether to turn on notifications (MOBILE_PLAN.md §8):
// what they're for in one line, then yes or not now. The phone's own prompt
// only comes after "Turn on", so a member never meets it cold. Gone once
// answered; Settings keeps the switch.
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { turnOnProblem } from "@/lib/push";
import { useLanguage } from "@/providers/language-provider";
import { usePush } from "@/providers/push-provider";
import { spacing } from "@/theme";

export function PushCard() {
  const { t } = useLanguage();
  const push = usePush();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<ReturnType<typeof turnOnProblem> | null>(null);

  const askable = push.permission === "undetermined" || push.permission === "denied";
  // Stays while busy or after a failure: allowed by the phone, but not saved yet.
  if (!busy && !failed && (!askable || push.asked !== false)) return null;

  const turnOn = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await push.turnOn();
    } catch (error) {
      setFailed(turnOnProblem(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t("mobile.push.title")} hint={t("mobile.push.reason")}>
      {failed ? <FormAlert text={t(failed)} /> : null}
      <View style={styles.actions}>
        <Button label={t("mobile.push.turnOn")} loading={busy} onPress={() => void turnOn()} style={styles.grow} />
        <Button label={t("mobile.push.notNow")} variant="ghost" disabled={busy} onPress={() => void push.notNow()} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  grow: { flexGrow: 1 },
});

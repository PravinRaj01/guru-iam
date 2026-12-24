// Settings → Notifications on this phone (#236): whether they're on, and the
// one next step for each state: turn on, connect the phone when it allows
// them but isn't saved with the API yet (#263), open the phone's settings when
// the phone blocks them, or send a test once on. Which reminders and when sit
// under it in Settings → Reminders.
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { ApiError } from "@guru/shared/api/client";
import { sendTestPush } from "@guru/shared/api/pushService";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { openPhoneSettings, turnOnProblem } from "@/lib/push";
import { useLanguage } from "@/providers/language-provider";
import { usePush } from "@/providers/push-provider";
import { spacing } from "@/theme";

type Note = { kind: "ok" | "error"; text: string } | null;

export function PushSettings() {
  const { t } = useLanguage();
  const push = usePush();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);

  const run = async (action: () => Promise<Note>) => {
    setBusy(true);
    setNote(null);
    try {
      setNote(await action());
    } finally {
      setBusy(false);
    }
  };

  const turnOn = () =>
    run(async () => {
      try {
        await push.turnOn();
        return null;
      } catch (error) {
        return { kind: "error", text: t(turnOnProblem(error)) };
      }
    });

  const test = () =>
    run(async () => {
      try {
        await sendTestPush();
        return { kind: "ok", text: t("mobile.push.testSent") };
      } catch (error) {
        // 404: the API has no phone for this member, so nothing to send to.
        const noPhone = error instanceof ApiError && error.status === 404;
        return { kind: "error", text: t(noPhone ? "mobile.push.testNoPhone" : "mobile.push.testFailed") };
      }
    });

  const state = push.permission;
  // Allowed by the phone isn't on yet: only a token saved with the API is.
  const on = state === "granted" && push.connected === true;
  const unsaved = state === "granted" && push.connected === false;
  const hint = on
    ? t("mobile.push.on")
    : unsaved
      ? t("mobile.push.notConnected")
      : state === "blocked"
        ? t("mobile.push.blocked")
        : t("mobile.push.off");
  const checking = state === null || (state === "granted" && push.connected === null);

  return (
    <Card title={t("settings.pushNotifications")} hint={checking ? undefined : hint}>
      {note?.kind === "error" ? <FormAlert text={note.text} /> : null}
      {note?.kind === "ok" ? (
        <AppText tone="primary" weight="500" accessibilityLiveRegion="polite">
          {note.text}
        </AppText>
      ) : null}
      <View style={styles.actions}>
        {on ? (
          <Button label={t("mobile.push.test")} variant="outline" loading={busy} onPress={() => void test()} />
        ) : null}
        {unsaved ? <Button label={t("mobile.push.connect")} loading={busy} onPress={() => void turnOn()} /> : null}
        {state === "undetermined" || state === "denied" ? (
          <Button label={t("mobile.push.turnOn")} loading={busy} onPress={() => void turnOn()} />
        ) : null}
        {state === "granted" || state === "blocked" ? (
          <Button label={t("mobile.push.openSettings")} variant="outline" onPress={() => void openPhoneSettings()} />
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.sm, marginTop: spacing.xs },
});

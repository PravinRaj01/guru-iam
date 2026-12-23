// Settings → Notifications on this phone (#236): whether they're on, and the
// one next step for each state: turn on, open the phone's settings when the
// phone blocks them, or send a test once on. Which reminders and when are
// still chosen on the website until Part M9.
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { sendTestPush } from "@guru/shared/api/pushService";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { openPhoneSettings } from "@/lib/push";
import { openOnWeb } from "@/lib/web";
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
      } catch {
        return { kind: "error", text: t("mobile.push.failed") };
      }
    });

  const test = () =>
    run(async () => {
      try {
        await sendTestPush();
        return { kind: "ok", text: t("mobile.push.testSent") };
      } catch {
        return { kind: "error", text: t("mobile.push.testFailed") };
      }
    });

  const state = push.permission;
  const hint =
    state === "granted" ? t("mobile.push.on") : state === "blocked" ? t("mobile.push.blocked") : t("mobile.push.off");

  return (
    <Card title={t("settings.pushNotifications")} hint={state === null ? undefined : hint}>
      {note?.kind === "error" ? <FormAlert text={note.text} /> : null}
      {note?.kind === "ok" ? (
        <AppText tone="primary" weight="500" accessibilityLiveRegion="polite">
          {note.text}
        </AppText>
      ) : null}
      <View style={styles.actions}>
        {state === "granted" ? (
          <Button label={t("mobile.push.test")} variant="outline" loading={busy} onPress={() => void test()} />
        ) : null}
        {state === "undetermined" || state === "denied" ? (
          <Button label={t("mobile.push.turnOn")} loading={busy} onPress={() => void turnOn()} />
        ) : null}
        {state === "granted" || state === "blocked" ? (
          <Button label={t("mobile.push.openSettings")} variant="outline" onPress={() => void openPhoneSettings()} />
        ) : null}
        <Button
          label={t("notifications.emptyAction")}
          variant="ghost"
          accessibilityHint={t("mobile.opensWebsite")}
          onPress={() => void openOnWeb("/settings#reminders")}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.sm, marginTop: spacing.xs },
});

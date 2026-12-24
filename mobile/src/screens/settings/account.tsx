// Settings → Account (#130): who is signed in and signing out, then starting
// over and deleting the account in their own red-bordered region, each behind
// a confirmation that names what goes. Deleting the account in the app is
// what Play and Apple require (MOBILE_PLAN.md §11).
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import type { TranslationKey } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { dialog } from "@/components/dialog";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

import { Divider } from "./parts";
import { PasswordSettings } from "./password";
import { saveProblem } from "./use-save-profile";

const RESET_LOSES: TranslationKey[] = [
  "settings.reset.streak",
  "settings.reset.records",
  "settings.reset.goals",
  "settings.reset.xp",
  "settings.reset.posts",
];

const DELETE_LOSES: TranslationKey[] = [
  "settings.delete.account",
  "settings.delete.history",
  "settings.delete.records",
  "settings.delete.goals",
  "settings.delete.posts",
];

export function AccountSettings() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const { user, signOut, startOver, deleteAccount } = useAuth();
  const [busy, setBusy] = useState<"out" | "reset" | "delete" | null>(null);
  const list = (items: TranslationKey[]) => items.map((key) => `•  ${t(key)}`).join("\n");

  const run = async (which: "reset" | "delete", action: () => Promise<void>, done: TranslationKey) => {
    setBusy(which);
    try {
      await action();
      dialog.alert(t(done), undefined, undefined, { tone: "success" });
    } catch (error) {
      dialog.alert(t("common.error"), saveProblem(error, t), undefined, { tone: "error" });
      setBusy(null);
    }
  };

  const confirmReset = () =>
    dialog.alert(
      t("settings.resetConfirm"),
      `${t("settings.resetLoses")}\n${list(RESET_LOSES)}\n\n${t("settings.resetKeeps")}`,
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("settings.resetAction"),
          style: "destructive",
          onPress: () => void run("reset", startOver, "settings.resetDone"),
        },
      ],
    );

  const confirmDelete = () =>
    dialog.alert(
      t("settings.deleteConfirm"),
      `${t("settings.cantUndo")}\n\n${t("settings.deleteLoses")}\n${list(DELETE_LOSES)}`,
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("settings.deleteAction"),
          style: "destructive",
          onPress: () => void run("delete", deleteAccount, "settings.deleteDone"),
        },
      ],
    );

  return (
    <>
      <Card title={t("settings.account")} hint={t("settings.accountDesc")}>
        {user?.email ? (
          <View>
            <AppText tone="muted">{t("settings.signedInAs")}</AppText>
            <AppText weight="600" selectable>
              {user.email}
            </AppText>
            {user.has_password === false ? (
              <AppText variant="caption" tone="muted">
                {t("settings.googleAccount")}
              </AppText>
            ) : null}
          </View>
        ) : null}
        <Button
          label={t("settings.signOut")}
          variant="outline"
          loading={busy === "out"}
          disabled={busy !== null && busy !== "out"}
          onPress={async () => {
            setBusy("out");
            // The gate goes back to the welcome screen.
            await signOut();
          }}
        />
      </Card>

      <PasswordSettings />

      <Card
        title={t("settings.danger")}
        hint={t("settings.dangerDesc")}
        style={{ borderColor: `${colors.destructive}99`, borderWidth: 1 }}
      >
        <View style={styles.row}>
          <AppText weight="600">{t("settings.resetTitle")}</AppText>
          <AppText tone="muted">{t("settings.resetDesc")}</AppText>
          <Button
            variant="outline"
            label={t("settings.resetAccount")}
            loading={busy === "reset"}
            disabled={busy !== null}
            onPress={confirmReset}
          />
        </View>
        <Divider />
        <View style={styles.row}>
          <AppText weight="600">{t("settings.deleteTitle")}</AppText>
          <AppText tone="muted">{t("settings.deleteDesc")}</AppText>
          <Button
            variant="outline"
            label={t("settings.deleteAccount")}
            loading={busy === "delete"}
            disabled={busy !== null}
            onPress={confirmDelete}
          />
        </View>
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  row: { gap: spacing.xs },
});

// The confirmation email's link, opened in the app (#252, MOBILE_PLAN.md §6
// B3): it confirms the address as soon as it opens, then says what that
// changes and where to go next, as the web's ConfirmEmail page does.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { confirmEmail, resendConfirmation } from "@guru/shared/api/authService";
import { ApiError } from "@guru/shared/api/client";
import type { TranslationKey } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormFrame } from "@/components/form-frame";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

// A link works once: every mount for the same token shares the one request.
const pending = new Map<string, Promise<void>>();
const confirmOnce = (token: string) => {
  if (!pending.has(token)) pending.set(token, confirmEmail(token));
  return pending.get(token)!;
};

type State = "working" | "done" | "expired" | "failed";

export function ConfirmEmail({ token }: { token?: string }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const { status, refreshUser } = useAuth();
  const [state, setState] = useState<State>(token ? "working" : "expired");
  const [resent, setResent] = useState<TranslationKey | null>(null);
  const [sending, setSending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const signedIn = status === "signedIn" || status === "onboarding";

  useEffect(() => {
    if (!token) return;
    let active = true;
    confirmOnce(token).then(
      () => {
        if (!active) return;
        setState("done");
        void refreshUser();
      },
      (error: unknown) => {
        if (!active) return;
        pending.delete(token); // a dropped connection can be retried
        setState(error instanceof ApiError && error.status === 400 ? "expired" : "failed");
      },
    );
    return () => {
      active = false;
    };
  }, [token, refreshUser, attempt]);

  const retry = () => {
    setState("working");
    setAttempt((n) => n + 1);
  };

  const resend = async () => {
    setSending(true);
    try {
      await resendConfirmation();
      setResent("confirm.resent");
    } catch (error) {
      setResent(error instanceof ApiError && error.status === 429 ? "confirm.resendLimited" : "auth.somethingWrong");
    } finally {
      setSending(false);
    }
  };

  const next = () => {
    if (status === "signedIn") router.replace("/community");
    else if (status === "onboarding") router.replace("/onboarding");
    else router.replace("/sign-in");
  };
  const nextLabel: TranslationKey =
    status === "signedIn"
      ? "confirm.toCommunity"
      : status === "onboarding"
        ? "mobile.link.toSetup"
        : "confirm.toSignIn";

  if (state === "working") {
    return (
      <FormFrame centered>
        <Card title={t("confirm.working")} hint={t("confirm.workingHint")}>
          <ActivityIndicator color={colors.primary} accessibilityLabel={t("confirm.working")} />
        </Card>
      </FormFrame>
    );
  }

  if (state === "done") {
    return (
      <FormFrame centered>
        <Card title={t("confirm.doneTitle")} hint={t("confirm.doneHint")}>
          <Button label={t(nextLabel)} onPress={next} />
        </Card>
      </FormFrame>
    );
  }

  const expired = state === "expired";
  return (
    <FormFrame centered>
      <Card
        title={t(expired ? "link.expiredTitle" : "confirm.failedTitle")}
        hint={t(expired ? (signedIn ? "confirm.expiredHint" : "confirm.expiredSignInHint") : "confirm.failedHint")}
        style={{ borderColor: `${colors.destructive}99`, borderWidth: 1 }}
      >
        <View style={styles.actions}>
          {!expired ? (
            <>
              <Button label={t("blocks.retry")} onPress={retry} />
              <Button variant="ghost" label={t(nextLabel)} onPress={next} />
            </>
          ) : signedIn ? (
            <>
              <Button
                label={t("confirm.resend")}
                loading={sending}
                disabled={resent === "confirm.resent"}
                onPress={() => void resend()}
              />
              {resent ? (
                <AppText tone="muted" style={styles.center} accessibilityLiveRegion="polite">
                  {t(resent)}
                </AppText>
              ) : null}
              <Button variant="ghost" label={t(nextLabel)} onPress={next} />
            </>
          ) : (
            <Button label={t("confirm.toSignIn")} onPress={next} />
          )}
        </View>
      </Card>
    </FormFrame>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.md, marginTop: spacing.sm },
  center: { textAlign: "center" },
});

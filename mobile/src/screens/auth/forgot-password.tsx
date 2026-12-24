// Ask for a reset link. The answer is the same whether or not the address has
// an account. On a phone with Guru, the link opens the app's reset-password
// screen (App Links, #252); otherwise the website.
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { fill } from "@guru/shared/i18n";
import { requestPasswordReset } from "@guru/shared/api/authService";

import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { TextField } from "@/components/text-field";
import { authProblem, emailError } from "@/lib/auth-errors";
import { useLanguage } from "@/providers/language-provider";
import { spacing } from "@/theme";
import type { TranslationKey } from "@guru/shared/i18n";

import { FormFrame } from "@/components/form-frame";

export function ForgotPassword() {
  const { t } = useLanguage();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? "");
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = async () => {
    const clean = email.trim();
    setEmail(clean);
    setProblem(null);
    const key = emailError(clean);
    setError(key ? t(key) : undefined);
    if (key) return;
    setLoading(true);
    try {
      await requestPasswordReset(clean);
      setSentTo(clean);
    } catch (err) {
      const found = authProblem(err, "reset");
      if ("field" in found) setError(t(found.text));
      else setProblem(found.form);
    } finally {
      setLoading(false);
    }
  };

  // Opened from an emailed link there may be nothing to go back to.
  const backToSignIn = () => (router.canGoBack() ? router.back() : router.replace("/sign-in"));

  if (sentTo) {
    return (
      <FormFrame>
        <Card title={t("reset.sentTitle")} hint={fill(t("reset.sentHint"), { email: sentTo })}>
          <View style={styles.fields}>
            <Button label={t("reset.backToSignIn")} onPress={backToSignIn} />
            <Button label={t("reset.tryAgain")} variant="outline" onPress={() => setSentTo(null)} />
          </View>
        </Card>
      </FormFrame>
    );
  }

  return (
    <FormFrame>
      <Card title={t("reset.askTitle")} hint={t("reset.askHint")}>
        <View style={styles.fields}>
          <TextField
            label={t("auth.email")}
            placeholder={t("auth.emailPlaceholder")}
            value={email}
            onChangeText={setEmail}
            error={error}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="send"
            onSubmitEditing={submit}
          />
          {problem ? <FormAlert text={t(problem)} /> : null}
          <Button label={t(loading ? "reset.sending" : "reset.send")} loading={loading} onPress={submit} />
        </View>
      </Card>
    </FormFrame>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.lg, marginTop: spacing.sm },
});

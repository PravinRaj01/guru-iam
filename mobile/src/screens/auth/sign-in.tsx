// Sign in with email and password. The app always stays signed in (MOBILE_PLAN.md
// §11), so there's no "Remember me"; the app lock covers a shared phone.
import { Link, router } from "expo-router";
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { TextField, type TextInputHandle } from "@/components/text-field";
import { authProblem, emailError, type AuthProblem } from "@/lib/auth-errors";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { spacing } from "@/theme";

import { FormFrame } from "@/components/form-frame";
import { GoogleSignIn } from "./google-sign-in";

export function SignIn() {
  const { t } = useLanguage();
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [problem, setProblem] = useState<AuthProblem | null>(null);
  const [loading, setLoading] = useState(false);
  const passwordRef = useRef<TextInputHandle>(null);

  const submit = async () => {
    // Phone keyboards often add a space after an autocompleted address.
    const clean = email.trim();
    setEmail(clean);
    setProblem(null);
    const emailKey = emailError(clean);
    const next = { email: emailKey ? t(emailKey) : undefined, password: password ? undefined : t("auth.passwordRequired") };
    setErrors(next);
    if (next.email || next.password) return;

    setLoading(true);
    try {
      // The gate moves on to the app (or onboarding) once the session is in.
      await signIn(clean, password);
    } catch (error) {
      const found = authProblem(error, "signIn");
      if ("field" in found) setErrors({ email: t(found.text) });
      else setProblem(found);
      setLoading(false);
    }
  };

  return (
    <FormFrame>
      <Card title={t("auth.signInTitle")} hint={t("auth.signInHint")}>
        <GoogleSignIn mode="signIn" />
        <View style={styles.fields}>
          <TextField
            label={t("auth.email")}
            placeholder={t("auth.emailPlaceholder")}
            value={email}
            onChangeText={setEmail}
            error={errors.email}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            submitBehavior="submit"
          />
          <TextField
            ref={passwordRef}
            label={t("auth.password")}
            value={password}
            onChangeText={setPassword}
            error={errors.password}
            password
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={submit}
            accessory={
              <Link href={{ pathname: "/forgot-password", params: { email: email.trim() } }} asChild>
                <AppText tone="primary" weight="600" accessibilityRole="link" style={styles.forgot}>
                  {t("auth.forgotPassword")}
                </AppText>
              </Link>
            }
          />
          {problem && "form" in problem ? <FormAlert text={t(problem.form)} /> : null}
          <Button label={t(loading ? "auth.signingIn" : "auth.signIn")} loading={loading} onPress={submit} />
        </View>
      </Card>
      <AppText tone="muted" style={styles.switch}>
        {`${t("auth.noAccount")} `}
        <AppText tone="primary" weight="600" accessibilityRole="link" onPress={() => router.replace("/sign-up")}>
          {t("auth.toSignUp")}
        </AppText>
      </AppText>
    </FormFrame>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.lg, marginTop: spacing.sm },
  forgot: { paddingVertical: spacing.xs },
  switch: { textAlign: "center" },
});

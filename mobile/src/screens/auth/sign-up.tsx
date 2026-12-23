// Create an account: an optional display name, email, password with its
// strength, and the password again. The account is signed in straight away and
// goes on to onboarding; when email is set up the server also sends a
// confirmation link in the language chosen here.
import { router } from "expo-router";
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { PASSWORD_MIN, STRENGTH, passwordStrength } from "@guru/shared/logic/passwordStrength";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { TextField, type TextInputHandle } from "@/components/text-field";
import { authProblem, emailError, type AuthProblem } from "@/lib/auth-errors";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing, type Palette } from "@/theme";

import { FormFrame } from "@/components/form-frame";
import { GoogleSignIn } from "./google-sign-in";
import { LegalNote } from "./legal-note";

const STRENGTH_TONE: Record<keyof typeof STRENGTH, keyof Palette> = {
  weak: "destructive",
  medium: "warning-strong",
  strong: "success",
};

type Errors = { email?: string; password?: string; confirm?: string };

export function SignUp() {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const { signUp } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<AuthProblem | null>(null);
  const [loading, setLoading] = useState(false);
  const emailRef = useRef<TextInputHandle>(null);
  const passwordRef = useRef<TextInputHandle>(null);
  const confirmRef = useRef<TextInputHandle>(null);

  const strength = password ? passwordStrength(password) : null;

  const submit = async () => {
    const clean = email.trim();
    setEmail(clean);
    setProblem(null);
    const emailKey = emailError(clean);
    const next: Errors = {
      email: emailKey ? t(emailKey) : undefined,
      password: !password ? t("auth.passwordRequired") : password.length < PASSWORD_MIN ? t("auth.passwordShort") : undefined,
      confirm: password && confirm !== password ? t("auth.passwordMismatch") : undefined,
    };
    setErrors(next);
    if (next.email || next.password || next.confirm) return;

    setLoading(true);
    try {
      await signUp(clean, password, name.trim() || undefined, language);
    } catch (error) {
      const found = authProblem(error, "signUp");
      if ("field" in found) setErrors({ email: t(found.text) });
      else setProblem(found);
      setLoading(false);
    }
  };

  return (
    <FormFrame>
      <Card title={t("auth.signUpTitle")} hint={t("auth.signUpHint")}>
        <GoogleSignIn mode="signUp" />
        <View style={styles.fields}>
          <TextField
            label={t("auth.displayName")}
            placeholder={t("auth.displayNamePlaceholder")}
            value={name}
            onChangeText={setName}
            autoComplete="nickname"
            maxLength={100}
            returnKeyType="next"
            onSubmitEditing={() => emailRef.current?.focus()}
            submitBehavior="submit"
          />
          <TextField
            ref={emailRef}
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
          <View style={styles.passwordGroup}>
            <TextField
              ref={passwordRef}
              label={t("auth.password")}
              value={password}
              onChangeText={setPassword}
              error={errors.password}
              hint={t("auth.passwordHint")}
              password
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="next"
              onSubmitEditing={() => confirmRef.current?.focus()}
              submitBehavior="submit"
            />
            {strength ? (
              <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
                {`${t("auth.passwordStrengthLabel")} `}
                <AppText variant="caption" weight="600" style={{ color: colors[STRENGTH_TONE[strength]] }}>
                  {t(STRENGTH[strength].label)}
                </AppText>
              </AppText>
            ) : null}
          </View>
          <TextField
            ref={confirmRef}
            label={t("auth.confirmPassword")}
            value={confirm}
            onChangeText={setConfirm}
            error={errors.confirm}
            password
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="go"
            onSubmitEditing={submit}
          />
          {problem && "form" in problem ? (
            <FormAlert text={t(problem.form)}>
              {problem.offerSignIn ? (
                <AppText tone="primary" weight="600" accessibilityRole="link" onPress={() => router.replace("/sign-in")}>
                  {t("auth.signInInstead")}
                </AppText>
              ) : null}
            </FormAlert>
          ) : null}
          <Button label={t(loading ? "auth.creatingAccount" : "auth.signUp")} loading={loading} onPress={submit} />
        </View>
      </Card>
      <AppText tone="muted" style={styles.switch}>
        {`${t("auth.hasAccount")} `}
        <AppText tone="primary" weight="600" accessibilityRole="link" onPress={() => router.replace("/sign-in")}>
          {t("auth.toSignIn")}
        </AppText>
      </AppText>
      <LegalNote />
    </FormFrame>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.lg, marginTop: spacing.sm },
  passwordGroup: { gap: spacing.xs },
  switch: { textAlign: "center" },
});

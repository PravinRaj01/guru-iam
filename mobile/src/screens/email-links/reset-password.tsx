// The reset email's link, opened in the app (#252, MOBILE_PLAN.md §6 B3). With
// a token it asks for the new password, signs in and ends every other
// session, as the web's ResetPassword page does. Without one it asks for the
// email again, like Forgot password.
import { router } from "expo-router";
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { ApiError } from "@guru/shared/api/client";
import type { TranslationKey } from "@guru/shared/i18n";
import { PASSWORD_MIN } from "@guru/shared/logic/passwordStrength";

import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { FormFrame } from "@/components/form-frame";
import { PasswordStrength } from "@/components/password-strength";
import { TextField, type TextInputHandle } from "@/components/text-field";
import { dialog } from "@/components/dialog";
import { authProblem } from "@/lib/auth-errors";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { ForgotPassword } from "@/screens/auth/forgot-password";
import { spacing } from "@/theme";

export function ResetPassword({ token }: { token?: string }) {
  const [askAgain, setAskAgain] = useState(false);
  if (!token || askAgain) return <ForgotPassword />;
  return <ChooseNewPassword token={token} onAskAgain={() => setAskAgain(true)} />;
}

type Errors = { password?: string; confirm?: string };

function ChooseNewPassword({ token, onAskAgain }: { token: string; onAskAgain: () => void }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const { resetPassword } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const [expired, setExpired] = useState(false);
  const [loading, setLoading] = useState(false);
  const confirmRef = useRef<TextInputHandle>(null);

  const submit = async () => {
    setProblem(null);
    const next: Errors = {
      password: !password
        ? t("auth.passwordRequired")
        : password.length < PASSWORD_MIN
          ? t("auth.passwordShort")
          : undefined,
      confirm: password && confirm !== password ? t("auth.passwordMismatch") : undefined,
    };
    setErrors(next);
    if (next.password || next.confirm) return;
    setLoading(true);
    try {
      await resetPassword(token, password);
      dialog.alert(t("reset.done"), t("reset.doneDesc"), undefined, { tone: "success" });
      router.replace("/");
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) setExpired(true);
      else {
        const found = authProblem(error, "reset");
        setProblem("form" in found ? found.form : "auth.somethingWrong");
      }
    } finally {
      setLoading(false);
    }
  };

  if (expired) {
    return (
      <FormFrame centered>
        <Card
          title={t("link.expiredTitle")}
          hint={t("reset.expiredHint")}
          style={{ borderColor: `${colors.destructive}99`, borderWidth: 1 }}
        >
          <Button label={t("reset.askAgain")} onPress={onAskAgain} />
        </Card>
      </FormFrame>
    );
  }

  return (
    <FormFrame>
      <Card title={t("reset.newTitle")} hint={t("reset.newHint")}>
        <View style={styles.fields}>
          <View style={styles.passwordGroup}>
            <TextField
              label={t("reset.newPassword")}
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
            <PasswordStrength password={password} />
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
          {problem ? <FormAlert text={t(problem)} /> : null}
          <Button label={t(loading ? "reset.saving" : "reset.save")} loading={loading} onPress={submit} />
        </View>
      </Card>
    </FormFrame>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.lg, marginTop: spacing.sm },
  passwordGroup: { gap: spacing.xs },
});

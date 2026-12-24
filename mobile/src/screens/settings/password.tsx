// Settings → Account → Password (#260), as on the web. A member with a
// password changes it with the current one. A member who signed up with
// Google adds one in two steps: choose it, then confirm with Google on the
// phone, since a signed-in session alone shouldn't be enough to set a
// password. Either way this phone stays signed in, every other device is
// signed out, and an email says what changed.
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { changePassword } from "@guru/shared/api/authService";
import { ApiError } from "@guru/shared/api/client";
import type { TranslationKey } from "@guru/shared/i18n";
import { PASSWORD_MIN } from "@guru/shared/logic/passwordStrength";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { PasswordStrength } from "@/components/password-strength";
import { Stepper } from "@/components/stepper";
import { TextField, type TextInputHandle } from "@/components/text-field";
import { dialog } from "@/components/dialog";
import { getGoogleIdToken, googleSignInAvailable } from "@/lib/google-sign-in";
import { isNetworkError } from "@/lib/problem";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { spacing } from "@/theme";

/** What went wrong, in the form's own words. */
function problem(error: unknown, adding: boolean): TranslationKey {
  if (!(error instanceof ApiError)) {
    if (isNetworkError(error)) return "auth.offline";
    // Google itself refused on the phone (no Play Services, for example).
    return adding ? "auth.googleFailed" : "auth.somethingWrong";
  }
  if (error.status === 400) return adding ? "settings.passwordGoogleFailed" : "settings.passwordWrong";
  if (error.status === 422) return "auth.passwordShort";
  if (error.status === 429) return "auth.tooMany";
  return "auth.somethingWrong";
}

type Errors = { current?: string; password?: string; confirm?: string };

/** The new password with its strength, then the same again. */
function NewPasswordFields({
  password,
  confirm,
  errors,
  onPassword,
  onConfirm,
  onDone,
}: {
  password: string;
  confirm: string;
  errors: Errors;
  onPassword: (v: string) => void;
  onConfirm: (v: string) => void;
  onDone: () => void;
}) {
  const { t } = useLanguage();
  const confirmRef = useRef<TextInputHandle>(null);
  return (
    <>
      <View style={styles.passwordGroup}>
        <TextField
          label={t("reset.newPassword")}
          value={password}
          onChangeText={onPassword}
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
        onChangeText={onConfirm}
        error={errors.confirm}
        password
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={onDone}
      />
    </>
  );
}

function useNewPassword() {
  const { t } = useLanguage();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const errorsFor = (): Errors => ({
    password: !password
      ? t("auth.passwordRequired")
      : password.length < PASSWORD_MIN
        ? t("auth.passwordShort")
        : undefined,
    confirm: password && confirm !== password ? t("auth.passwordMismatch") : undefined,
  });
  return { password, confirm, setPassword, setConfirm, errorsFor };
}

function ChangePassword({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { t } = useLanguage();
  const [current, setCurrent] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<TranslationKey | null>(null);
  const [saving, setSaving] = useState(false);
  const next = useNewPassword();
  const newRef = useRef<TextInputHandle>(null);

  const submit = async () => {
    setFailure(null);
    const found: Errors = { current: current ? undefined : t("auth.passwordRequired"), ...next.errorsFor() };
    setErrors(found);
    if (found.current || found.password || found.confirm) return;
    setSaving(true);
    try {
      await changePassword({ currentPassword: current, newPassword: next.password });
      onDone();
    } catch (error) {
      setFailure(problem(error, false));
      setSaving(false);
    }
  };

  return (
    <View style={styles.fields}>
      <AppText tone="muted">{t("settings.passwordChangeHint")}</AppText>
      <TextField
        label={t("settings.passwordCurrent")}
        value={current}
        onChangeText={setCurrent}
        error={errors.current}
        password
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="next"
        onSubmitEditing={() => newRef.current?.focus()}
        submitBehavior="submit"
      />
      <NewPasswordFields
        password={next.password}
        confirm={next.confirm}
        errors={errors}
        onPassword={next.setPassword}
        onConfirm={next.setConfirm}
        onDone={submit}
      />
      {failure ? <FormAlert text={t(failure)} /> : null}
      <Button label={t(saving ? "reset.saving" : "settings.passwordSave")} loading={saving} onPress={submit} />
      <Button label={t("common.cancel")} variant="outline" disabled={saving} onPress={onCancel} />
    </View>
  );
}

function AddPassword({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { t } = useLanguage();
  const [step, setStep] = useState<1 | 2>(1);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<TranslationKey | null>(null);
  const [saving, setSaving] = useState(false);
  const next = useNewPassword();

  const toGoogle = () => {
    const found = next.errorsFor();
    setErrors(found);
    if (!found.password && !found.confirm) setStep(2);
  };

  const confirmWithGoogle = async () => {
    setFailure(null);
    setSaving(true);
    try {
      const credential = await getGoogleIdToken();
      if (!credential) {
        setSaving(false); // the Google dialog was closed
        return;
      }
      await changePassword({ googleCredential: credential, newPassword: next.password });
      onDone();
    } catch (error) {
      setFailure(problem(error, true));
      setSaving(false);
    }
  };

  return (
    <View style={styles.fields}>
      <Stepper
        current={step}
        total={2}
        label={t(step === 1 ? "settings.passwordStepChoose" : "settings.passwordConfirmGoogle")}
      />
      {step === 1 ? (
        <>
          <AppText tone="muted">{t("settings.passwordChooseHint")}</AppText>
          <NewPasswordFields
            password={next.password}
            confirm={next.confirm}
            errors={errors}
            onPassword={next.setPassword}
            onConfirm={next.setConfirm}
            onDone={toGoogle}
          />
          <Button label={t("settings.passwordContinue")} onPress={toGoogle} />
          <Button label={t("common.cancel")} variant="outline" onPress={onCancel} />
        </>
      ) : (
        <>
          <AppText tone="muted">{t("settings.passwordGoogleHint")}</AppText>
          {failure ? <FormAlert text={t(failure)} /> : null}
          <Button
            label={t(saving ? "reset.saving" : "settings.passwordConfirmGoogle")}
            loading={saving}
            onPress={confirmWithGoogle}
          />
          <Button label={t("common.back")} variant="outline" disabled={saving} onPress={() => setStep(1)} />
        </>
      )}
    </View>
  );
}

export function PasswordSettings() {
  const { t } = useLanguage();
  const { user } = useAuth();
  // Which form is open. Fixed when it opens: saving a new password changes
  // has_password, and the open form mustn't switch under the member.
  const [openAs, setOpenAs] = useState<"add" | "change" | null>(null);
  const adding = user?.has_password === false;
  // Without Google sign-in in this build there's no way to confirm, so don't offer it.
  if (!user || (adding && !googleSignInAvailable)) return null;

  const done = () => {
    const added = openAs === "add";
    setOpenAs(null);
    if (added)
      dialog.alert(t("settings.passwordAdded"), t("settings.passwordAddedDesc"), undefined, { tone: "success" });
    else dialog.alert(t("settings.passwordChanged"), t("settings.passwordChangedDesc"), undefined, { tone: "success" });
  };
  const cancel = () => setOpenAs(null);
  const shownAdds = openAs ? openAs === "add" : adding;

  return (
    <Card
      title={t(openAs ? (shownAdds ? "settings.passwordAdd" : "settings.passwordChange") : "settings.password")}
      hint={t(shownAdds ? "settings.passwordAddDesc" : "settings.passwordDesc")}
    >
      {openAs === "add" ? <AddPassword onDone={done} onCancel={cancel} /> : null}
      {openAs === "change" ? <ChangePassword onDone={done} onCancel={cancel} /> : null}
      {openAs === null ? (
        <Button
          variant="outline"
          label={t(adding ? "settings.passwordAdd" : "settings.passwordChange")}
          onPress={() => setOpenAs(adding ? "add" : "change")}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.lg },
  passwordGroup: { gap: spacing.xs },
});

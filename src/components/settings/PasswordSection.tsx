// Settings → Account → Password (#260). A member with a password changes it
// with the current one. A member who signed up with Google adds one in two
// steps: choose it, then confirm with Google, since a signed-in session alone
// shouldn't be enough to set a password. Either way this device stays signed
// in, every other device is signed out, and an email says what changed.
import { useState } from "react";
import { AlertCircle, KeyRound, Loader2 } from "lucide-react";
import { GoogleSignIn } from "@/components/auth/GoogleSignIn";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { Section } from "@/components/blocks/Section";
import { Stepper } from "@/components/blocks/Stepper";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { GOOGLE_SIGN_IN_CONFIGURED } from "@/lib/googleClient";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/apiClient";
import { changePassword } from "@guru/shared/api/authService";
import type { TranslationKey } from "@guru/shared/i18n";
import { PASSWORD_MIN, STRENGTH, passwordStrength } from "@guru/shared/logic/passwordStrength";

/** What went wrong, in the dialog's own words. */
function problem(error: unknown, adding: boolean): TranslationKey {
  if (!(error instanceof ApiError)) return error instanceof TypeError ? "auth.offline" : "auth.somethingWrong";
  if (error.status === 400) return adding ? "settings.passwordGoogleFailed" : "settings.passwordWrong";
  if (error.status === 422) return "auth.passwordShort";
  if (error.status === 429) return "auth.tooMany";
  return "auth.somethingWrong";
}

function FormAlert({ text }: { text: TranslationKey }) {
  const { t } = useLanguage();
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
      <p>{t(text)}</p>
    </div>
  );
}

/** New password with its strength, then the same again. Returns whether both are fine. */
function useNewPassword() {
  const { t } = useLanguage();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [confirmError, setConfirmError] = useState("");

  const check = () => {
    const tooShort = !password ? t("auth.passwordRequired") : password.length < PASSWORD_MIN ? t("auth.passwordShort") : "";
    setPasswordError(tooShort);
    const mismatch = !tooShort && password !== confirm ? t("auth.passwordMismatch") : "";
    setConfirmError(mismatch);
    return !tooShort && !mismatch;
  };

  const strength = password ? STRENGTH[passwordStrength(password)] : null;
  const fields = (
    <>
      <div className="space-y-2">
        <Label htmlFor="settings-new-password">{t("reset.newPassword")}</Label>
        <PasswordInput
          id="settings-new-password"
          value={password}
          onChange={(v) => {
            setPassword(v);
            if (passwordError && v.length >= PASSWORD_MIN) setPasswordError("");
          }}
          invalid={!!passwordError}
          describedBy={passwordError ? "settings-new-password-error" : "settings-new-password-hint"}
          autoComplete="new-password"
        />
        {passwordError ? (
          <p id="settings-new-password-error" className="text-sm text-destructive">
            {passwordError}
          </p>
        ) : (
          <p id="settings-new-password-hint" className="text-sm text-muted-foreground" aria-live="polite">
            {strength ? (
              <>
                {t("auth.passwordStrengthLabel")}{" "}
                <span className={cn("font-medium", strength.color)}>{t(strength.label)}</span>
              </>
            ) : (
              t("auth.passwordHint")
            )}
          </p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="settings-confirm-password">{t("auth.confirmPassword")}</Label>
        <PasswordInput
          id="settings-confirm-password"
          value={confirm}
          onChange={(v) => {
            setConfirm(v);
            if (confirmError && v === password) setConfirmError("");
          }}
          invalid={!!confirmError}
          describedBy={confirmError ? "settings-confirm-password-error" : undefined}
          autoComplete="new-password"
        />
        {confirmError && (
          <p id="settings-confirm-password-error" className="text-sm text-destructive">
            {confirmError}
          </p>
        )}
      </div>
    </>
  );
  return { password, fields, check };
}

function ChangePasswordForm({ onDone }: { onDone: () => void }) {
  const { t } = useLanguage();
  const [current, setCurrent] = useState("");
  const [currentError, setCurrentError] = useState("");
  const [error, setError] = useState<TranslationKey | null>(null);
  const [saving, setSaving] = useState(false);
  const next = useNewPassword();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const missing = current ? "" : t("auth.passwordRequired");
    setCurrentError(missing);
    if (!next.check() || missing) return;
    setSaving(true);
    try {
      await changePassword({ currentPassword: current, newPassword: next.password });
      onDone();
    } catch (err) {
      setError(problem(err, false));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="settings-current-password">{t("settings.passwordCurrent")}</Label>
        <PasswordInput
          id="settings-current-password"
          value={current}
          onChange={(v) => {
            setCurrent(v);
            if (currentError && v) setCurrentError("");
          }}
          invalid={!!currentError}
          describedBy={currentError ? "settings-current-password-error" : undefined}
          autoComplete="current-password"
        />
        {currentError && (
          <p id="settings-current-password-error" className="text-sm text-destructive">
            {currentError}
          </p>
        )}
      </div>
      {next.fields}
      {error && <FormAlert text={error} />}
      <DialogFooter>
        <Button type="submit" className="min-h-11 w-full sm:w-auto" disabled={saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
          {t(saving ? "reset.saving" : "settings.passwordSave")}
        </Button>
      </DialogFooter>
    </form>
  );
}

function AddPasswordForm({ onDone }: { onDone: () => void }) {
  const { t } = useLanguage();
  const [step, setStep] = useState<1 | 2>(1);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [saving, setSaving] = useState(false);
  const next = useNewPassword();

  const save = async (credential: string) => {
    setError(null);
    setSaving(true);
    try {
      await changePassword({ googleCredential: credential, newPassword: next.password });
      onDone();
    } catch (err) {
      setError(problem(err, true));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <Stepper
        current={step}
        total={2}
        label={t(step === 1 ? "settings.passwordStepChoose" : "settings.passwordConfirmGoogle")}
      />
      {step === 1 ? (
        <form
          noValidate
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (next.check()) setStep(2);
          }}
        >
          <p className="text-sm text-muted-foreground">{t("settings.passwordChooseHint")}</p>
          {next.fields}
          <DialogFooter>
            <Button type="submit" className="min-h-11 w-full sm:w-auto">
              {t("settings.passwordContinue")}
            </Button>
          </DialogFooter>
        </form>
      ) : (
        <div className="space-y-5">
          <p className="text-sm text-muted-foreground">{t("settings.passwordGoogleHint")}</p>
          {saving ? (
            <p className="flex min-h-11 items-center justify-center gap-2 text-sm text-muted-foreground" aria-live="polite">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              {t("reset.saving")}
            </p>
          ) : (
            <GoogleSignIn mode="confirm" onCredential={save} />
          )}
          {error && <FormAlert text={error} />}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11 w-full sm:w-auto" onClick={() => setStep(1)} disabled={saving}>
              {t("common.back")}
            </Button>
          </DialogFooter>
        </div>
      )}
    </div>
  );
}

export function PasswordSection() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { toast } = useToast();
  // Which dialog is open. Fixed when it opens: saving a new password changes
  // has_password, and the open form mustn't switch under the member.
  const [openAs, setOpenAs] = useState<"add" | "change" | null>(null);
  const adding = user?.has_password === false;
  // Without the Google button there is no way to confirm, so don't offer it.
  if (!user || (adding && !GOOGLE_SIGN_IN_CONFIGURED)) return null;

  const done = () => {
    const added = openAs === "add";
    setOpenAs(null);
    toast(
      added
        ? { title: t("settings.passwordAdded"), description: t("settings.passwordAddedDesc") }
        : { title: t("settings.passwordChanged"), description: t("settings.passwordChangedDesc") },
    );
  };

  const title = t(adding ? "settings.passwordAdd" : "settings.passwordChange");
  const dialogAdds = openAs === "add";
  return (
    <Section title={t("settings.password")} description={t(adding ? "settings.passwordAddDesc" : "settings.passwordDesc")}>
      <Button variant="outline" className="w-full sm:w-auto" onClick={() => setOpenAs(adding ? "add" : "change")}>
        <KeyRound className="mr-2 h-4 w-4" aria-hidden />
        {title}
      </Button>
      <Dialog open={openAs !== null} onOpenChange={(next) => !next && setOpenAs(null)}>
        <DialogContent className="max-h-[90vh] max-w-[90vw] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t(dialogAdds ? "settings.passwordAdd" : "settings.passwordChange")}</DialogTitle>
            <DialogDescription>{t(dialogAdds ? "settings.passwordAddDesc" : "settings.passwordChangeHint")}</DialogDescription>
          </DialogHeader>
          {/* Mounted only while open, so every opening starts empty. */}
          {openAs === "add" && <AddPasswordForm onDone={done} />}
          {openAs === "change" && <ChangePasswordForm onDone={done} />}
        </DialogContent>
      </Dialog>
    </Section>
  );
}

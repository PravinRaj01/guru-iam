// Password reset (#145). Without a token it asks for the email and sends a
// link; the link opens this page again with ?token=…, which asks for the new
// password, signs in and ends every other session.
import { useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { AlertCircle, KeyRound, Loader2, MailCheck } from "lucide-react";
import { AccountLinkCard } from "@/components/auth/AccountLinkCard";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { PASSWORD_MIN, STRENGTH, passwordStrength } from "@guru/shared/logic/passwordStrength";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { setSessionInfo } from "@/hooks/useSessionManager";
import { fill, type TranslationKey } from "@guru/shared/i18n";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/apiClient";
import { requestPasswordReset } from "@guru/shared/api/authService";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What went wrong, in the form's own words. */
function problem(error: unknown): TranslationKey {
  if (!(error instanceof ApiError)) return error instanceof TypeError ? "auth.offline" : "auth.somethingWrong";
  if (error.status === 429) return "auth.tooMany";
  if (error.status === 503) return "reset.unavailable";
  return "auth.somethingWrong";
}

function FormAlert({ text, children }: { text: TranslationKey; children?: React.ReactNode }) {
  const { t } = useLanguage();
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
      <p>
        {t(text)}
        {children}
      </p>
    </div>
  );
}

function AskForLink() {
  const { t } = useLanguage();
  const location = useLocation();
  const [email, setEmail] = useState((location.state as { email?: string } | null)?.email ?? "");
  const [emailError, setEmailError] = useState("");
  const [error, setError] = useState<TranslationKey | null>(null);
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = email.trim();
    setEmail(clean);
    setError(null);
    const invalid = !clean ? t("auth.emailRequired") : !EMAIL.test(clean) ? t("auth.emailInvalid") : "";
    setEmailError(invalid);
    if (invalid) return;
    setLoading(true);
    try {
      await requestPasswordReset(clean);
      setSentTo(clean);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) setEmailError(t("auth.emailInvalid"));
      else setError(problem(err));
    } finally {
      setLoading(false);
    }
  };

  if (sentTo) {
    return (
      <AccountLinkCard icon={MailCheck} tone="success" title={t("reset.sentTitle")} hint={fill(t("reset.sentHint"), { email: sentTo })}>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button asChild className="min-h-11 flex-1">
            <Link to="/auth">{t("reset.backToSignIn")}</Link>
          </Button>
          <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={() => setSentTo(null)}>
            {t("reset.tryAgain")}
          </Button>
        </div>
      </AccountLinkCard>
    );
  }

  return (
    <AccountLinkCard icon={KeyRound} title={t("reset.askTitle")} hint={t("reset.askHint")}>
      <form onSubmit={submit} noValidate className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="reset-email">{t("auth.email")}</Label>
          <Input
            id="reset-email"
            type="email"
            autoComplete="email"
            placeholder={t("auth.emailPlaceholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!emailError || undefined}
            aria-describedby={emailError ? "reset-email-error" : undefined}
            className={emailError ? "border-destructive" : ""}
            required
          />
          {emailError && (
            <p id="reset-email-error" className="text-sm text-destructive">
              {emailError}
            </p>
          )}
        </div>
        {error && <FormAlert text={error} />}
        <Button type="submit" className="min-h-11 w-full" disabled={loading}>
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
          {t(loading ? "reset.sending" : "reset.send")}
        </Button>
      </form>
      <p className="mt-5 border-t pt-4 text-center text-sm text-muted-foreground">
        <Link to="/auth" className="rounded-sm font-medium text-primary underline-offset-2 hover:underline">
          {t("reset.backToSignIn")}
        </Link>
      </p>
    </AccountLinkCard>
  );
}

function ChooseNewPassword({ token }: { token: string }) {
  const { t } = useLanguage();
  const { resetPassword } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [confirmError, setConfirmError] = useState("");
  const [error, setError] = useState<TranslationKey | null>(null);
  const [expired, setExpired] = useState(false);
  const [loading, setLoading] = useState(false);
  const strength = password ? STRENGTH[passwordStrength(password)] : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const tooShort = !password ? t("auth.passwordRequired") : password.length < PASSWORD_MIN ? t("auth.passwordShort") : "";
    setPasswordError(tooShort);
    if (tooShort) return;
    if (password !== confirm) {
      setConfirmError(t("auth.passwordMismatch"));
      return;
    }
    setConfirmError("");
    setLoading(true);
    try {
      await resetPassword(token, password);
      setSessionInfo(true);
      toast({ title: t("reset.done"), description: t("reset.doneDesc") });
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 400) setExpired(true);
      else setError(problem(err));
    } finally {
      setLoading(false);
    }
  };

  if (expired) {
    return (
      <AccountLinkCard icon={AlertCircle} tone="destructive" title={t("link.expiredTitle")} hint={t("reset.expiredHint")}>
        <Button asChild className="min-h-11 w-full">
          <Link to="/reset-password">{t("reset.askAgain")}</Link>
        </Button>
      </AccountLinkCard>
    );
  }

  return (
    <AccountLinkCard icon={KeyRound} title={t("reset.newTitle")} hint={t("reset.newHint")}>
      <form onSubmit={submit} noValidate className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="new-password">{t("reset.newPassword")}</Label>
          <PasswordInput
            id="new-password"
            value={password}
            onChange={(v) => {
              setPassword(v);
              if (passwordError && v.length >= PASSWORD_MIN) setPasswordError("");
            }}
            invalid={!!passwordError}
            describedBy={passwordError ? "new-password-error" : "new-password-hint"}
            autoComplete="new-password"
          />
          {passwordError ? (
            <p id="new-password-error" className="text-sm text-destructive">
              {passwordError}
            </p>
          ) : (
            <p id="new-password-hint" className="text-sm text-muted-foreground" aria-live="polite">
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
          <Label htmlFor="confirm-new-password">{t("auth.confirmPassword")}</Label>
          <PasswordInput
            id="confirm-new-password"
            value={confirm}
            onChange={(v) => {
              setConfirm(v);
              if (confirmError && v === password) setConfirmError("");
            }}
            invalid={!!confirmError}
            describedBy={confirmError ? "confirm-new-password-error" : undefined}
            autoComplete="new-password"
          />
          {confirmError && (
            <p id="confirm-new-password-error" className="text-sm text-destructive">
              {confirmError}
            </p>
          )}
        </div>
        {error && <FormAlert text={error} />}
        <Button type="submit" className="min-h-11 w-full" disabled={loading}>
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
          {t(loading ? "reset.saving" : "reset.save")}
        </Button>
      </form>
    </AccountLinkCard>
  );
}

const ResetPassword = () => {
  const [params] = useSearchParams();
  const token = params.get("token");
  return token ? <ChooseNewPassword token={token} /> : <AskForLink />;
};

export default ResetPassword;

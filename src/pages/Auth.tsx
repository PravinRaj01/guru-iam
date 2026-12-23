// Sign-in and sign-up (#131): the form on one side and, on a desktop, a calm
// panel with the tagline and what the app does on the other. On a phone it's
// one column: the header, the tagline, then the form.
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { AlertCircle, CalendarCheck, Eye, EyeOff, Loader2, MessageCircleHeart, Users, type LucideIcon } from "lucide-react";
import { GoogleSignIn } from "@/components/auth/GoogleSignIn";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { setSessionInfo } from "@/hooks/useSessionManager";
import type { TranslationKey } from "@/i18n";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/apiClient";
import { getMyProfile } from "@/services/profileService";

const POINTS: { icon: LucideIcon; text: TranslationKey }[] = [
  { icon: CalendarCheck, text: "auth.point.track" },
  { icon: MessageCircleHeart, text: "auth.point.coach" },
  { icon: Users, text: "auth.point.community" },
];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// The same minimum as the backend's sign-up (schemas/auth.py). Sign-in has none,
// so passwords made under the old 6-character rule still work.
const PASSWORD_MIN = 8;

// Length matters most; mixing kinds of character and avoiding repeats help.
// "aaaaaaaaaa" is weak however long it is.
function passwordStrength(value: string): "weak" | "medium" | "strong" {
  if (value.length < PASSWORD_MIN || new Set(value).size < 4) return "weak";
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(value)).length;
  const score = Number(value.length >= 12) + Number(value.length >= 16) + Number(kinds >= 2) + Number(kinds >= 3);
  return score >= 3 ? "strong" : score >= 1 ? "medium" : "weak";
}

const STRENGTH = {
  weak: { label: "auth.passwordWeak", color: "text-destructive" },
  medium: { label: "auth.passwordMedium", color: "text-warning-strong" },
  strong: { label: "auth.passwordStrong", color: "text-success" },
} as const;

type FormError = { text: TranslationKey; offerSignIn?: boolean };

function PasswordInput({
  id,
  value,
  onChange,
  onBlur,
  invalid,
  describedBy,
  autoComplete,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  invalid?: boolean;
  describedBy?: string;
  autoComplete: string;
}) {
  const { t } = useLanguage();
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={shown ? "text" : "password"}
        placeholder="••••••••"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        autoComplete={autoComplete}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={cn("pr-10", invalid && "border-destructive")}
        required
      />
      <button
        type="button"
        onClick={() => setShown(!shown)}
        aria-label={shown ? t("auth.hidePassword") : t("auth.showPassword")}
        className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        {shown ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
      </button>
    </div>
  );
}

const Auth = () => {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pseudonym, setPseudonym] = useState("");
  const [loading, setLoading] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [confirmError, setConfirmError] = useState("");
  // What the server said, shown inside the form instead of a passing toast.
  const [formError, setFormError] = useState<FormError | null>(null);
  const [rememberMe, setRememberMe] = useState(true);
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  // Where RequireAuth was sending the visitor before it asked them to sign in.
  const returnTo = (location.state as { from?: string } | null)?.from ?? "/";
  const { t } = useLanguage();
  const { signIn, signUp, signInWithGoogle } = useAuth();

  const validateEmail = (value: string) => {
    const trimmed = value.trim();
    const error = !trimmed ? t("auth.emailRequired") : !EMAIL.test(trimmed) ? t("auth.emailInvalid") : "";
    setEmailError(error);
    return !error;
  };

  const validatePassword = (value: string) => {
    const error = !value
      ? t("auth.passwordRequired")
      : !isLogin && value.length < PASSWORD_MIN
        ? t("auth.passwordShort")
        : "";
    setPasswordError(error);
    return !error;
  };

  const strength = password ? STRENGTH[passwordStrength(password)] : null;

  const switchMode = () => {
    setIsLogin(!isLogin);
    setEmailError("");
    setPasswordError("");
    setConfirmError("");
    setFormError(null);
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    // Phone keyboards often add a space after an autocompleted address.
    const cleanEmail = email.trim();
    setEmail(cleanEmail);
    const emailOk = validateEmail(cleanEmail);
    const passwordOk = validatePassword(password);
    if (!emailOk || !passwordOk) return;

    if (!isLogin && password !== confirmPassword) {
      setConfirmError(t("auth.passwordMismatch"));
      return;
    }
    setConfirmError("");

    setLoading(true);
    try {
      if (isLogin) {
        await signIn(cleanEmail, password);
        setSessionInfo(rememberMe);
        toast({ title: t("auth.welcomeBack") });
        navigate(returnTo, { replace: true });
      } else {
        // The backend signs the new account in straight away (no confirmation email).
        await signUp(cleanEmail, password, pseudonym.trim() || undefined);
        setSessionInfo(true);
        toast({ title: t("auth.accountCreated"), description: t("auth.accountCreatedDesc") });
        setTimeout(() => navigate("/onboarding"), 500);
      }
    } catch (error: unknown) {
      if (!(error instanceof ApiError)) {
        // fetch itself failed: offline, or the API couldn't be reached.
        setFormError({ text: error instanceof TypeError ? "auth.offline" : "auth.somethingWrong" });
      } else if (error.status === 401) {
        setFormError({ text: "auth.wrongCredentials" });
      } else if (error.status === 409) {
        setFormError({ text: "auth.emailTaken", offerSignIn: true });
      } else if (error.status === 429) {
        setFormError({ text: "auth.tooMany" });
      } else if (error.status === 422) {
        // The server's email check is stricter than the pattern above.
        setEmailError(t("auth.emailInvalid"));
      } else {
        setFormError({ text: "auth.somethingWrong" });
      }
    } finally {
      setLoading(false);
    }
  };

  // Google's button hands over a signed ID token (#168). A new account goes
  // to onboarding; anyone else goes where they were headed.
  const handleGoogle = async (credential: string) => {
    setFormError(null);
    setLoading(true);
    try {
      await signInWithGoogle(credential);
      setSessionInfo(rememberMe);
      const profile = await getMyProfile().catch(() => null);
      if (profile && !profile.onboarding_completed) {
        navigate("/onboarding", { replace: true });
      } else {
        toast({ title: t("auth.welcomeBack") });
        navigate(returnTo, { replace: true });
      }
    } catch (error: unknown) {
      if (!(error instanceof ApiError)) {
        setFormError({ text: error instanceof TypeError ? "auth.offline" : "auth.somethingWrong" });
      } else if (error.status === 409 && String(error.detail).includes("different Google account")) {
        setFormError({ text: "auth.googleOtherAccount" });
      } else if (error.status === 429) {
        setFormError({ text: "auth.tooMany" });
      } else {
        setFormError({ text: "auth.googleFailed" });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-gradient-calm">
      <div className="mx-auto grid min-h-dvh max-w-6xl gap-8 px-4 py-5 sm:py-6 lg:grid-cols-2 lg:gap-10 lg:py-8">
        <div className="flex flex-col">
          <PublicHeader />

          <div className="flex flex-1 flex-col items-center justify-center gap-6 py-8">
            <p className="max-w-md text-center text-heading font-medium text-foreground/80 lg:hidden">{t("auth.tagline")}</p>

            <section
              aria-labelledby="auth-title"
              className="w-full max-w-md rounded-xl border bg-card p-6 text-card-foreground shadow-soft sm:p-8"
            >
              <h1 id="auth-title" className="text-title font-semibold tracking-tight">
                {isLogin ? t("auth.signInTitle") : t("auth.signUpTitle")}
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                {isLogin ? t("auth.signInHint") : t("auth.signUpHint")}
              </p>

              <GoogleSignIn mode={isLogin ? "signin" : "signup"} onCredential={handleGoogle} />

              <form onSubmit={handleAuth} noValidate className="mt-6 space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="email">{t("auth.email")}</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    placeholder={t("auth.emailPlaceholder")}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (emailError) validateEmail(e.target.value);
                    }}
                    onBlur={() => {
                      const trimmed = email.trim();
                      setEmail(trimmed);
                      if (trimmed) validateEmail(trimmed);
                    }}
                    aria-invalid={!!emailError || undefined}
                    aria-describedby={emailError ? "email-error" : undefined}
                    className={emailError ? "border-destructive" : ""}
                    required
                  />
                  {emailError && (
                    <p id="email-error" className="text-sm text-destructive">
                      {emailError}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="password">{t("auth.password")}</Label>
                  <PasswordInput
                    id="password"
                    value={password}
                    onChange={(v) => {
                      setPassword(v);
                      if (passwordError) validatePassword(v);
                    }}
                    onBlur={() => password && validatePassword(password)}
                    invalid={!!passwordError}
                    describedBy={passwordError ? "password-error" : !isLogin ? "password-hint" : undefined}
                    autoComplete={isLogin ? "current-password" : "new-password"}
                  />
                  {passwordError && (
                    <p id="password-error" className="text-sm text-destructive">
                      {passwordError}
                    </p>
                  )}
                  {!isLogin && !passwordError && (
                    <p id="password-hint" className="text-sm text-muted-foreground" aria-live="polite">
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

                {!isLogin && (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="confirmPassword">{t("auth.confirmPassword")}</Label>
                      <PasswordInput
                        id="confirmPassword"
                        value={confirmPassword}
                        onChange={(v) => {
                          setConfirmPassword(v);
                          if (confirmError && v === password) setConfirmError("");
                        }}
                        invalid={!!confirmError}
                        describedBy={confirmError ? "confirm-error" : undefined}
                        autoComplete="new-password"
                      />
                      {confirmError && (
                        <p id="confirm-error" className="text-sm text-destructive">
                          {confirmError}
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="pseudonym">{t("auth.displayName")}</Label>
                      <Input
                        id="pseudonym"
                        type="text"
                        autoComplete="nickname"
                        placeholder={t("auth.displayNamePlaceholder")}
                        value={pseudonym}
                        maxLength={100}
                        onChange={(e) => setPseudonym(e.target.value)}
                      />
                    </div>
                  </>
                )}

                {isLogin && (
                  <div className="flex items-center gap-3">
                    <Checkbox
                      id="rememberMe"
                      checked={rememberMe}
                      onCheckedChange={(checked) => setRememberMe(checked === true)}
                      className="h-5 w-5 rounded-md"
                    />
                    <Label htmlFor="rememberMe" className="cursor-pointer text-sm font-medium">
                      {t("auth.rememberMe")}
                    </Label>
                  </div>
                )}

                {formError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
                    <p>
                      {t(formError.text)}
                      {formError.offerSignIn && (
                        <>
                          {" "}
                          <button
                            type="button"
                            onClick={switchMode}
                            className="rounded-sm font-medium text-primary underline underline-offset-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {t("auth.signInInstead")}
                          </button>
                        </>
                      )}
                    </p>
                  </div>
                )}

                <Button type="submit" className="min-h-11 w-full" disabled={loading}>
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
                  {loading
                    ? isLogin
                      ? t("auth.signingIn")
                      : t("auth.creatingAccount")
                    : isLogin
                      ? t("auth.signIn")
                      : t("auth.signUp")}
                </Button>
              </form>

              <div className="mt-5 border-t pt-4 text-center text-sm text-muted-foreground">
                {isLogin ? t("auth.noAccount") : t("auth.hasAccount")}{" "}
                <button
                  type="button"
                  onClick={switchMode}
                  className="rounded-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {isLogin ? t("auth.toSignUp") : t("auth.toSignIn")}
                </button>
              </div>
            </section>

            {/* Without the calm panel, what the app does sits under the form. */}
            <ul className="grid w-full max-w-md gap-3 sm:grid-cols-3 lg:hidden">
              {POINTS.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-sm text-foreground/80 sm:flex-col sm:text-center">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card text-brand shadow-soft">
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  {t(text)}
                </li>
              ))}
            </ul>

            <p className="max-w-md text-center text-xs text-muted-foreground">
              {t("auth.agreePrefix")}{" "}
              <Link to="/terms" className="text-primary hover:underline">
                {t("auth.terms")}
              </Link>{" "}
              {t("auth.and")}{" "}
              <Link to="/privacy" className="text-primary hover:underline">
                {t("auth.privacy")}
              </Link>
              .
            </p>
          </div>
        </div>

        {/* The calm panel: the same built-in background and wash as the app. */}
        <aside className="relative hidden overflow-hidden rounded-2xl border shadow-soft lg:flex">
          <div
            aria-hidden
            className="absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: "url(/backgrounds/mist.svg)" }}
          />
          <div aria-hidden className="absolute inset-0 bg-background/10 dark:bg-background/80" />
          <div className="relative mt-auto space-y-8 p-10">
            {/* The Guru butterfly, as in the header and the app icon. */}
            <span className="flex h-28 w-28 items-center justify-center rounded-full bg-card/90 shadow-soft">
              <img src="/logos/logo.webp" alt="" className="h-16 w-16" decoding="async" />
            </span>
            <p className="max-w-md font-alfa-slab text-display leading-tight text-foreground">{t("auth.tagline")}</p>
            <ul className="space-y-3">
              {POINTS.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-body text-foreground/90">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card/80 text-brand shadow-soft">
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  {t(text)}
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
};

export default Auth;

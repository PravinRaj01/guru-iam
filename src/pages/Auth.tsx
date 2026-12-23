// The landing page and sign-in together (#131, #203, #209). On a desktop the
// left column stays put while the story of what Guru does scrolls on the
// right. A first-time visitor sees a brief of the story there, with Sign in and
// Create account; the end of the story, or either button, opens the form.
// On a phone it's the form alone, with three short points under it (#215).
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { AlertCircle, ArrowLeft, CalendarCheck, Loader2, MessageCircleHeart, Users, type LucideIcon } from "lucide-react";
import { GoogleSignIn } from "@/components/auth/GoogleSignIn";
import { LandingBrief } from "@/components/auth/LandingBrief";
import { LandingStory } from "@/components/auth/LandingStory";
import { CHAPTERS, scrollStory, storyElement, useStoryProgress } from "@/components/auth/storyProgress";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { PASSWORD_MIN, STRENGTH, passwordStrength } from "@guru/shared/logic/passwordStrength";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { setSessionInfo } from "@/hooks/useSessionManager";
import type { TranslationKey } from "@guru/shared/i18n";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/apiClient";
import { getMyProfile } from "@guru/shared/api/profileService";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type FormError = { text: TranslationKey; offerSignIn?: boolean };

// Set after a sign-in or sign-up on this device: a returning member gets the
// form straight away instead of the brief.
const RETURNING = "guru-returning";
const isReturning = () => {
  try {
    return localStorage.getItem(RETURNING) === "1";
  } catch {
    return false;
  }
};
const markReturning = () => {
  try {
    localStorage.setItem(RETURNING, "1");
  } catch {
    // Private mode: they see the brief next time, nothing worse.
  }
};

const DESKTOP = "(min-width: 1024px)";

// On a phone the story is left out: what Guru does sits under the form in
// three lines (#215).
const POINTS: { icon: LucideIcon; text: TranslationKey; tone: string }[] = [
  { icon: CalendarCheck, text: "auth.point.track", tone: "bg-success/15 text-success" },
  { icon: MessageCircleHeart, text: "auth.point.coach", tone: "bg-brand/15 text-brand" },
  { icon: Users, text: "auth.point.community", tone: "bg-chart-2/15 text-chart-2" },
];

function useIsDesktop() {
  const [desktop, setDesktop] = useState(() => window.matchMedia?.(DESKTOP).matches === true);
  useEffect(() => {
    const query = window.matchMedia?.(DESKTOP);
    if (!query) return;
    const onChange = () => setDesktop(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return desktop;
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
  const { t, language } = useLanguage();
  const { signIn, signUp, signInWithGoogle } = useAuth();

  // The brief or the form in the left column (desktop only; a phone always has
  // the form). Anyone sent here from a deeper page (a notification link to the
  // journal, say), or who has signed in on this device before, starts on the
  // form. Opening the site itself redirects from "/": that's a visitor, so they
  // get the brief.
  const isDesktop = useIsDesktop();
  const [view, setView] = useState<"brief" | "form">(() => {
    const from = (location.state as { from?: string } | null)?.from;
    return (from && from !== "/") || isReturning() ? "form" : "brief";
  });

  const showBrief = isDesktop && view === "brief";
  const passed = useStoryProgress(isDesktop);
  const briefRef = useRef<HTMLDivElement>(null);
  const lastPassed = useRef(passed);

  const focusEmail = () => setTimeout(() => document.getElementById("email")?.focus({ preventScroll: true }), 0);

  // Scrolling into the last part of the story opens the form. It stays open
  // when they scroll back up, so nothing typed is lost.
  useEffect(() => {
    const reached = passed >= CHAPTERS.length && lastPassed.current < CHAPTERS.length;
    lastPassed.current = passed;
    if (!reached || view !== "brief") return;
    const hadFocus = briefRef.current?.contains(document.activeElement) ?? false;
    setView("form");
    if (hadFocus) focusEmail();
  }, [passed, view]);

  // Sign in or Create account in the brief: skip to the form in that mode,
  // with the story at its end.
  const openForm = (mode: "signin" | "signup") => {
    if ((mode === "signin") !== isLogin) switchMode();
    setView("form");
    scrollStory("end");
    focusEmail();
  };

  const backToBrief = () => {
    setView("brief");
    scrollStory("top");
    setTimeout(() => document.getElementById("brief-title")?.focus({ preventScroll: true }), 0);
  };

  // "Create your account" at the end of the story: the form switches to
  // sign-up and the email field takes focus (on a phone, scrolling up to it).
  const startSignUp = () => {
    if (isLogin) switchMode();
    setView("form");
    setTimeout(() => document.getElementById("email")?.focus(), 0);
  };

  // "Already have an account? Sign in" at the end of the story.
  const startSignIn = () => {
    if (!isLogin) switchMode();
    setView("form");
    setTimeout(() => document.getElementById("email")?.focus(), 0);
  };

  // On a desktop the page doesn't scroll; the story does. A wheel anywhere
  // else moves the story, unless the form column itself can still scroll that
  // way (a short window).
  const forwardWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const story = isDesktop ? storyElement() : null;
    // React events bubble through portals: a wheel inside a dialog is not for the story.
    if (!story || story.contains(e.target as Node) || !e.currentTarget.contains(e.target as Node)) return;
    const column = (e.target as HTMLElement).closest<HTMLElement>("[data-auth-column]");
    if (column) {
      const canDown = column.scrollTop + column.clientHeight < column.scrollHeight - 1;
      const canUp = column.scrollTop > 0;
      if ((e.deltaY > 0 && canDown) || (e.deltaY < 0 && canUp)) return;
    }
    story.scrollBy?.({ top: e.deltaY });
  };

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
        markReturning();
        setSessionInfo(rememberMe);
        toast({ title: t("auth.welcomeBack") });
        navigate(returnTo, { replace: true });
      } else {
        // The backend signs the new account in straight away. When email is set
        // up it also sends a confirmation link, in the language chosen here (#145).
        const user = await signUp(cleanEmail, password, pseudonym.trim() || undefined, language);
        markReturning();
        setSessionInfo(true);
        toast({
          title: t("auth.accountCreated"),
          description: t(user?.needs_email_confirmation ? "auth.accountCreatedCheckEmail" : "auth.accountCreatedDesc"),
        });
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
      markReturning();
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
    // One page (#207, #213): the background runs behind everything and stays
    // still. On a desktop the page itself doesn't scroll: the story scrolls in
    // its own area (--slide high, a little taller than the left card), fading
    // into the background at its edges, and the form column stays put.
    <div
      onWheel={forwardWheel}
      className="relative isolate min-h-dvh w-full [--slide:min(calc(100dvh-8rem),48rem)] lg:h-dvh lg:overflow-hidden"
    >
      <div
        aria-hidden
        className="fixed inset-0 -z-10 bg-gradient-calm bg-cover bg-center [--wash:0.15] dark:[--wash:0.8]"
        style={{
          backgroundImage:
            "linear-gradient(hsl(var(--background) / var(--wash)), hsl(var(--background) / var(--wash))), url(/backgrounds/mist.svg)",
        }}
      />
      {/* The wordmark, language and light/dark, centred at the top. On a
          desktop the bar floats there while the slides pass beneath it. */}
      <div className="pointer-events-none flex justify-center px-4 pt-4 lg:fixed lg:inset-x-0 lg:top-3 lg:z-40 lg:pt-0">
        <div className="pointer-events-auto max-w-full">
          <PublicHeader centered />
        </div>
      </div>
      <div className="mx-auto grid max-w-[96rem] gap-6 px-4 sm:px-6 lg:h-full lg:grid-cols-[25rem_minmax(0,1fr)] lg:items-center lg:gap-12 xl:px-10">
        <div data-auth-column className="flex flex-col py-5 sm:py-6 lg:h-full lg:overflow-y-auto lg:py-16 lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden">
          <div className="flex flex-1 flex-col items-center justify-center gap-5 py-4 lg:py-0">
            {showBrief ? (
              <div ref={briefRef} className="contents">
                <LandingBrief passed={passed} onChoose={openForm} />
              </div>
            ) : (
              <>
                {isDesktop && (
                  <button
                    type="button"
                    onClick={backToBrief}
                    className="flex w-full max-w-md items-center gap-1.5 rounded-sm text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden />
                    {t("landing.brief.back")}
                  </button>
                )}
                <section
                  aria-labelledby="auth-title"
                  className="w-full max-w-md rounded-xl border bg-card p-6 text-card-foreground shadow-soft motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300 sm:p-8"
                >
                  <img src="/logos/logo.webp" alt="" className="mx-auto mb-4 h-16 w-16" decoding="async" />
                  <h1 id="auth-title" className="text-center text-title font-semibold tracking-tight">
                    {isLogin ? t("auth.signInTitle") : t("auth.signUpTitle")}
                  </h1>
                  <p className="mt-1.5 text-center text-sm leading-relaxed text-muted-foreground">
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
                      <div className="flex items-baseline justify-between gap-3">
                        <Label htmlFor="password">{t("auth.password")}</Label>
                        {isLogin && (
                          <Link
                            to="/reset-password"
                            state={{ email: email.trim() }}
                            className="rounded-sm text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {t("auth.forgotPassword")}
                          </Link>
                        )}
                      </div>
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

                {!isDesktop && (
                  <ul className="grid w-full max-w-md gap-3">
                    {POINTS.map(({ icon: Icon, text, tone }) => (
                      <li key={text} className="flex items-center gap-3 text-sm text-foreground/85">
                        <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", tone)}>
                          <Icon className="h-4 w-4" aria-hidden />
                        </span>
                        {t(text)}
                      </li>
                    ))}
                  </ul>
                )}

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
              </>
            )}
          </div>
        </div>

        {isDesktop && <LandingStory onStart={startSignUp} onSignIn={startSignIn} />}
      </div>
    </div>
  );
};

export default Auth;

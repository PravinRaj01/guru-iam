import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import StorageImage from "@/components/StorageImage";
import { setSessionInfo } from "@/hooks/useSessionManager";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";

const Auth = () => {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pseudonym, setPseudonym] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  // Where RequireAuth was sending the visitor before it asked them to sign in.
  const returnTo = (location.state as { from?: string } | null)?.from ?? "/";
  const { t } = useLanguage();
  const { signIn, signUp } = useAuth();

  const validateEmail = (email: string) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email) {
      setEmailError("Email is required");
      return false;
    }
    if (!emailRegex.test(email)) {
      setEmailError("Please enter a valid email");
      return false;
    }
    setEmailError("");
    return true;
  };

  const validatePassword = (password: string) => {
    if (!password) {
      setPasswordError("Password is required");
      return false;
    }
    if (password.length < 6) {
      setPasswordError("Password must be at least 6 characters");
      return false;
    }
    setPasswordError("");
    return true;
  };

  const getPasswordStrength = (password: string) => {
    if (password.length === 0) return { strength: "", color: "" };
    if (password.length < 6) return { strength: t("auth.passwordWeak"), color: "text-destructive" };
    if (password.length < 10) return { strength: t("auth.passwordMedium"), color: "text-warning" };
    return { strength: t("auth.passwordStrong"), color: "text-success" };
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();

    const isEmailValid = validateEmail(email);
    const isPasswordValid = validatePassword(password);

    if (!isEmailValid || !isPasswordValid) return;

    if (!isLogin && password !== confirmPassword) {
      setPasswordError("Passwords do not match");
      return;
    }

    setLoading(true);

    try {
      if (isLogin) {
        await signIn(email, password);
        setSessionInfo(rememberMe);
        toast({ title: "Welcome back!", description: "You have successfully signed in." });
        navigate(returnTo, { replace: true });
      } else {
        // The backend signs the new account in straight away (no confirmation email).
        await signUp(email, password, pseudonym);
        setSessionInfo(true);
        toast({ title: "Account created!", description: "Please complete the onboarding to personalize your experience." });
        setTimeout(() => navigate("/onboarding"), 500);
      }
    } catch (error: unknown) {
      toast({ title: "Authentication Error", description: (error instanceof Error && error.message) || "An error occurred during authentication", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center p-4 bg-gradient-calm">
      <Card className="w-full max-w-md p-8 bg-card/80 backdrop-blur-xl border-border/50">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-4">
            <StorageImage bucket="logos" path="logo.webp" alt="I Am Sober" className="h-20 w-20" />
          </div>
          <h1 className="text-2xl font-alfa-slab text-teal-600">i am sober.</h1>
          <p className="text-muted-foreground text-neutral-300">{t("auth.tagline")}</p>
        </div>

        <form onSubmit={handleAuth} className="space-y-6">
          <div className="space-y-4">
            <div>
              <Label htmlFor="email">{t("auth.email")}</Label>
              <Input
                id="email" type="email" placeholder={t("auth.emailPlaceholder")}
                value={email}
                onChange={(e) => { setEmail(e.target.value); if (emailError) validateEmail(e.target.value); }}
                onBlur={() => validateEmail(email)}
                className={emailError ? "border-destructive" : ""} required
              />
              {emailError && <p className="text-sm text-destructive mt-1">{emailError}</p>}
            </div>

            <div>
              <Label htmlFor="password">{t("auth.password")}</Label>
              <div className="relative">
                <Input
                  id="password" type={showPassword ? "text" : "password"} placeholder="••••••••"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); if (passwordError) validatePassword(e.target.value); }}
                  onBlur={() => validatePassword(password)}
                  className={passwordError ? "border-destructive pr-10" : "pr-10"} required
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {passwordError && <p className="text-sm text-destructive mt-1">{passwordError}</p>}
              {!isLogin && password && (
                <p className={`text-sm mt-1 ${getPasswordStrength(password).color}`}>
                  {getPasswordStrength(password).strength && `${t("auth.passwordStrengthLabel")} ${getPasswordStrength(password).strength}`}
                </p>
              )}
            </div>

            {!isLogin && (
              <div>
                <Label htmlFor="confirmPassword">{t("auth.confirmPassword")}</Label>
                <div className="relative">
                  <Input id="confirmPassword" type={showConfirmPassword ? "text" : "password"} placeholder="••••••••"
                    value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="pr-10" required />
                  <button type="button" onClick={() => setShowConfirmPassword(!showConfirmPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            {!isLogin && (
              <div>
                <Label htmlFor="pseudonym">{t("auth.displayName")}</Label>
                <Input id="pseudonym" type="text" placeholder={t("auth.displayNamePlaceholder")} value={pseudonym} onChange={(e) => setPseudonym(e.target.value)} />
              </div>
            )}
          </div>

          {isLogin && (
            <div className="flex items-center space-x-3">
              <Checkbox id="rememberMe" checked={rememberMe} onCheckedChange={(checked) => setRememberMe(checked as boolean)}
                className="h-5 w-5 rounded-md border-2 border-primary data-[state=checked]:bg-primary data-[state=checked]:border-primary" />
              <Label htmlFor="rememberMe" className="text-sm font-medium cursor-pointer text-foreground">{t("auth.rememberMe")}</Label>
            </div>
          )}

          <div className="space-y-4">
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isLogin ? t("auth.signingIn") : t("auth.creatingAccount")}</>
              ) : (
                isLogin ? t("auth.signIn") : t("auth.signUp")
              )}
            </Button>
            <div className="text-center">
              <Button type="button" variant="link" onClick={() => { setIsLogin(!isLogin); setEmailError(""); setPasswordError(""); }}>
                {isLogin ? t("auth.needAccount") : t("auth.haveAccount")}
              </Button>
            </div>
          </div>
        </form>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          {t("auth.agreePrefix")}{" "}
          <Link to="/terms" className="text-primary hover:underline">{t("auth.terms")}</Link>{" "}
          {t("auth.and")}{" "}
          <Link to="/privacy" className="text-primary hover:underline">{t("auth.privacy")}</Link>
        </p>
      </Card>
    </div>
  );
};

export default Auth;

// The page the confirmation email opens (#145): it confirms the address as soon
// as it loads, then says what that changes and where to go next.
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { AlertCircle, Loader2, MailCheck, MailWarning } from "lucide-react";
import { AccountLinkCard } from "@/components/auth/AccountLinkCard";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { TranslationKey } from "@guru/shared/i18n";
import { ApiError } from "@/services/apiClient";
import { confirmEmail, resendConfirmation } from "@guru/shared/api/authService";

// A link works once, and React runs effects twice in development: every
// mount for the same token shares the one request.
const pending = new Map<string, Promise<void>>();
const confirmOnce = (token: string) => {
  if (!pending.has(token)) pending.set(token, confirmEmail(token));
  return pending.get(token)!;
};

type State = "working" | "done" | "expired" | "failed";

const ConfirmEmail = () => {
  const { t } = useLanguage();
  const { user, refreshUser } = useAuth();
  const [params] = useSearchParams();
  const token = params.get("token");
  const [state, setState] = useState<State>(token ? "working" : "expired");
  const [resent, setResent] = useState<TranslationKey | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!token) return;
    let active = true;
    confirmOnce(token).then(
      () => {
        if (!active) return;
        setState("done");
        void refreshUser(); // the banner in the app goes
      },
      (error: unknown) => {
        if (!active) return;
        pending.delete(token); // a dropped connection can be retried by reloading
        setState(error instanceof ApiError && error.status === 400 ? "expired" : "failed");
      },
    );
    return () => {
      active = false;
    };
  }, [token, refreshUser]);

  const resend = async () => {
    setSending(true);
    try {
      await resendConfirmation();
      setResent("confirm.resent");
    } catch (error) {
      setResent(error instanceof ApiError && error.status === 429 ? "confirm.resendLimited" : "auth.somethingWrong");
    } finally {
      setSending(false);
    }
  };

  if (state === "working") {
    return <AccountLinkCard icon={Loader2} busy title={t("confirm.working")} hint={t("confirm.workingHint")} />;
  }

  if (state === "done") {
    return (
      <AccountLinkCard icon={MailCheck} tone="success" title={t("confirm.doneTitle")} hint={t("confirm.doneHint")}>
        <Button asChild className="min-h-11 w-full">
          <Link to={user ? "/community" : "/auth"}>{t(user ? "confirm.toCommunity" : "confirm.toSignIn")}</Link>
        </Button>
      </AccountLinkCard>
    );
  }

  return (
    <AccountLinkCard
      icon={state === "expired" ? MailWarning : AlertCircle}
      tone="destructive"
      title={t(state === "expired" ? "link.expiredTitle" : "confirm.failedTitle")}
      hint={t(state === "expired" ? (user ? "confirm.expiredHint" : "confirm.expiredSignInHint") : "confirm.failedHint")}
    >
      {user ? (
        <div className="space-y-3">
          <Button type="button" className="min-h-11 w-full" onClick={resend} disabled={sending || resent === "confirm.resent"}>
            {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            {t("confirm.resend")}
          </Button>
          {resent && (
            <p role="status" className="text-center text-sm text-muted-foreground">
              {t(resent)}
            </p>
          )}
        </div>
      ) : (
        <Button asChild className="min-h-11 w-full">
          <Link to="/auth">{t("confirm.toSignIn")}</Link>
        </Button>
      )}
    </AccountLinkCard>
  );
};

export default ConfirmEmail;

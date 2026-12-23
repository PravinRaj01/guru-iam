// A slim bar under the top bar while the member's email isn't confirmed (#145).
// It says what confirming unlocks, offers the link again, and can be closed for
// the rest of the visit. Confirming in another tab or on another device is
// picked up when the member comes back to this one.
import { useEffect, useState } from "react";
import { Loader2, Mail, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { fill, type TranslationKey } from "@guru/shared/i18n";
import { ApiError } from "@/services/apiClient";
import { resendConfirmation } from "@guru/shared/api/authService";

const HIDDEN_KEY = "guru_confirm_banner_hidden";

export function EmailConfirmBanner() {
  const { t } = useLanguage();
  const { user, refreshUser } = useAuth();
  const needed = !!user?.needs_email_confirmation;
  const [hidden, setHidden] = useState(() => sessionStorage.getItem(HIDDEN_KEY) === "1");
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<TranslationKey | null>(null);

  useEffect(() => {
    if (!needed) return;
    void refreshUser();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshUser();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [needed, refreshUser]);

  if (!user?.needs_email_confirmation || hidden) return null;

  const resend = async () => {
    setSending(true);
    try {
      await resendConfirmation();
      setNote("confirm.resent");
    } catch (error) {
      setNote(error instanceof ApiError && error.status === 429 ? "confirm.resendLimited" : "auth.somethingWrong");
    } finally {
      setSending(false);
    }
  };

  const hide = () => {
    sessionStorage.setItem(HIDDEN_KEY, "1");
    setHidden(true);
  };

  return (
    <div role="region" aria-label={t("confirm.bannerLabel")} className="relative z-20 shrink-0 border-b bg-card/95">
      <div className="mx-auto flex max-w-7xl items-start gap-3 px-3 py-2.5 sm:items-center sm:px-4">
        <Mail className="mt-0.5 h-4 w-4 shrink-0 text-brand sm:mt-0" aria-hidden />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-medium">{t("confirm.bannerTitle")}</span>{" "}
          <span className="text-muted-foreground" role="status">
            {note ? t(note) : fill(t("confirm.bannerHint"), { email: user.email })}
          </span>
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="shrink-0"
          onClick={resend}
          disabled={sending || note === "confirm.resent"}
        >
          {sending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />}
          {t("confirm.resendShort")}
        </Button>
        <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={hide} aria-label={t("confirm.bannerHide")}>
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}

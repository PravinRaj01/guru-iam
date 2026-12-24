// Settings → Account (#130): signing out, then starting over and deleting the
// account in their own red-bordered region, each behind a confirmation.
import { useState } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, LogOut, RefreshCw, Trash2 } from "lucide-react";
import { Section } from "@/components/blocks/Section";
import { PasswordSection } from "@/components/settings/PasswordSection";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import type { TranslationKey } from "@guru/shared/i18n";
import { errorMessage } from "@guru/shared/logic/errors";
import { auth } from "@guru/shared/api/authService";
import { deleteMyAccount, resetMyData } from "@guru/shared/api/profileService";

const RESET_LOSES: TranslationKey[] = [
  "settings.reset.streak",
  "settings.reset.records",
  "settings.reset.goals",
  "settings.reset.xp",
  "settings.reset.posts",
];

const DELETE_LOSES: TranslationKey[] = [
  "settings.delete.account",
  "settings.delete.history",
  "settings.delete.records",
  "settings.delete.goals",
  "settings.delete.posts",
];

function Consequences({ items }: { items: TranslationKey[] }) {
  const { t } = useLanguage();
  return (
    <ul className="mt-2 list-inside list-disc space-y-1 text-left">
      {items.map((key) => (
        <li key={key}>{t(key)}</li>
      ))}
    </ul>
  );
}

export function AccountSection() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [resetting, setResetting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const signOut = async () => {
    await auth.signOut();
    navigate("/auth");
  };

  const reset = async () => {
    setResetting(true);
    try {
      await resetMyData();
      queryClient.invalidateQueries();
      toast({ title: t("settings.resetDone") });
      navigate("/onboarding", { replace: true });
    } catch (error) {
      toast({ title: t("common.error"), description: errorMessage(error), variant: "destructive" });
    } finally {
      setResetting(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      // Deletes the account itself, not only its data, then signs out locally.
      await deleteMyAccount();
      toast({ title: t("settings.deleteDone") });
      navigate("/auth");
    } catch (error) {
      toast({ title: t("common.error"), description: errorMessage(error), variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Section title={t("settings.account")} description={t("settings.accountDesc")}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {user?.email && (
            <p className="min-w-0 break-all text-sm text-muted-foreground">
              {t("settings.signedInAs")} <span className="font-medium text-foreground">{user.email}</span>
              {user.has_password === false && <span className="block">{t("settings.googleAccount")}</span>}
            </p>
          )}
          <Button onClick={signOut} variant="outline" className="w-full sm:w-auto">
            <LogOut className="mr-2 h-4 w-4" aria-hidden />
            {t("settings.signOut")}
          </Button>
        </div>
      </Section>

      <PasswordSection />

      <Section
        title={t("settings.danger")}
        description={t("settings.dangerDesc")}
        className="border-destructive/60"
      >
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium">{t("settings.resetTitle")}</p>
              <p className="text-sm text-muted-foreground">{t("settings.resetDesc")}</p>
            </div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" className="w-full shrink-0 border-warning-strong/50 text-warning-strong hover:bg-warning/10 sm:w-auto">
                  <RefreshCw className="mr-2 h-4 w-4" aria-hidden />
                  {t("settings.resetAccount")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent className="max-w-[90vw] sm:max-w-md">
                <AlertDialogHeader>
                  <AlertDialogTitle className="flex items-center gap-2">
                    <AlertTriangle className="h-5 w-5 text-warning-strong" aria-hidden />
                    {t("settings.resetConfirm")}
                  </AlertDialogTitle>
                  <AlertDialogDescription asChild>
                    <div>
                      {t("settings.resetLoses")}
                      <Consequences items={RESET_LOSES} />
                      <p className="mt-3 font-medium">{t("settings.resetKeeps")}</p>
                    </div>
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
                  <AlertDialogCancel className="w-full sm:w-auto">{t("common.cancel")}</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={reset}
                    disabled={resetting}
                    className="w-full bg-warning text-warning-foreground hover:bg-warning/90 sm:w-auto"
                  >
                    {resetting ? t("common.loading") : t("settings.resetAction")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>

          <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium">{t("settings.deleteTitle")}</p>
              <p className="text-sm text-muted-foreground">{t("settings.deleteDesc")}</p>
            </div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  className="w-full shrink-0 border-destructive/50 text-destructive hover:bg-destructive/10 sm:w-auto"
                >
                  <Trash2 className="mr-2 h-4 w-4" aria-hidden />
                  {t("settings.deleteAccount")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent className="max-w-[90vw] sm:max-w-md">
                <AlertDialogHeader>
                  <AlertDialogTitle className="flex items-center gap-2 text-destructive">
                    <Trash2 className="h-5 w-5" aria-hidden />
                    {t("settings.deleteConfirm")}
                  </AlertDialogTitle>
                  <AlertDialogDescription asChild>
                    <div>
                      <p className="font-bold text-destructive">{t("settings.cantUndo")}</p>
                      <p className="mt-3">{t("settings.deleteLoses")}</p>
                      <Consequences items={DELETE_LOSES} />
                    </div>
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
                  <AlertDialogCancel className="w-full sm:w-auto">{t("common.cancel")}</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={remove}
                    disabled={deleting}
                    className="w-full bg-destructive hover:bg-destructive/90 sm:w-auto"
                  >
                    {deleting ? t("common.loading") : t("settings.deleteAction")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      </Section>
    </div>
  );
}

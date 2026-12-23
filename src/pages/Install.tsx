// Install (#131): add Guru to the home screen. One region that says which way
// works on this device: the browser's own prompt, the steps on an iPhone, or
// where to look in other browsers.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, CheckCircle2, Download, Smartphone } from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import type { TranslationKey } from "@guru/shared/i18n";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const BENEFITS: TranslationKey[] = ["install.offline", "install.faster", "install.fullScreen", "install.homeScreen"];
const IOS_STEPS: TranslationKey[] = ["install.ios1", "install.ios2", "install.ios3"];

export default function Install() {
  const navigate = useNavigate();
  // Opened from a link or a new tab there is no page to go back to, so go to Today.
  const goBack = () => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate("/"));
  const { t } = useLanguage();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(() => window.matchMedia?.("(display-mode: standalone)").matches ?? false);
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") setIsInstalled(true);
    setDeferredPrompt(null);
  };

  return (
    <div className="min-h-dvh w-full bg-gradient-calm">
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col px-4 py-5 sm:py-6">
        <PublicHeader home="/" />

        <main className="flex flex-1 flex-col justify-center gap-4 py-8">
          <Button variant="ghost" className="-ml-3 self-start" onClick={goBack}>
            <ArrowLeft className="mr-2 h-4 w-4" aria-hidden />
            {t("common.back")}
          </Button>

          <section aria-labelledby="install-title" className="rounded-xl border bg-card p-6 text-card-foreground shadow-soft sm:p-8">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent text-brand">
                <Smartphone className="h-6 w-6" aria-hidden />
              </span>
              <div className="min-w-0">
                <h1 id="install-title" className="text-title font-semibold tracking-tight">
                  {t("install.title")}
                </h1>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t("install.subtitle")}</p>
              </div>
            </div>

            <div className="mt-6 border-t pt-6">
              {isInstalled ? (
                <div className="space-y-4">
                  <p className="flex items-center gap-2 text-sm">
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden />
                    {t("install.installed")}
                  </p>
                  <Button onClick={() => navigate("/")} className="min-h-11 w-full">
                    {t("install.openApp")}
                  </Button>
                </div>
              ) : isIOS ? (
                <div className="space-y-4">
                  <p className="text-sm font-medium">{t("install.iosIntro")}</p>
                  <ol className="space-y-3 text-sm">
                    {IOS_STEPS.map((key, i) => (
                      <li key={key} className="flex items-start gap-3">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-brand">
                          {i + 1}
                        </span>
                        <span className="pt-0.5">{t(key)}</span>
                      </li>
                    ))}
                  </ol>
                  <Button onClick={() => navigate("/")} variant="outline" className="min-h-11 w-full">
                    {t("install.continueBrowser")}
                  </Button>
                </div>
              ) : deferredPrompt ? (
                <div className="space-y-4">
                  <ul className="space-y-2 text-sm">
                    {BENEFITS.map((key) => (
                      <li key={key} className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden />
                        {t(key)}
                      </li>
                    ))}
                  </ul>
                  <Button onClick={handleInstall} className="min-h-11 w-full">
                    <Download className="mr-2 h-4 w-4" aria-hidden />
                    {t("install.install")}
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">{t("install.otherBrowser")}</p>
                  <Button onClick={() => navigate("/")} variant="outline" className="min-h-11 w-full">
                    {t("install.continueBrowser")}
                  </Button>
                </div>
              )}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}

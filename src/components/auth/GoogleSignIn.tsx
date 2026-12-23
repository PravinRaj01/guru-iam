// "Continue with Google" above the email form (#168): Google's own button
// (Google Identity Services), then an "or" divider. Google's script loads only
// on this page and only when VITE_GOOGLE_CLIENT_ID is set; without it, or when
// the script is blocked, neither the button nor the divider shows.
import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { useLanguage } from "@/contexts/LanguageContext";

const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim();
const SCRIPT = "https://accounts.google.com/gsi/client";

interface GoogleId {
  initialize(options: {
    client_id: string;
    callback: (response: { credential: string }) => void;
    ux_mode: "popup";
    context: "signin" | "signup";
    itp_support: boolean;
  }): void;
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

let loading: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null;
      reject(new Error("Google sign-in script didn't load"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export function GoogleSignIn({
  mode,
  onCredential,
}: {
  mode: "signin" | "signup";
  /** Gets Google's ID token, to send to POST /auth/google. */
  onCredential: (credential: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const callback = useRef(onCredential);
  callback.current = onCredential;
  const { resolvedTheme } = useTheme();
  const { t, language } = useLanguage();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!CLIENT_ID) return;
    let cancelled = false;
    loadScript()
      .then(() => {
        const el = box.current;
        const id = window.google?.accounts.id;
        if (cancelled || !el || !id) return;
        id.initialize({
          client_id: CLIENT_ID,
          callback: ({ credential }) => callback.current(credential),
          ux_mode: "popup",
          context: mode,
          itp_support: true,
        });
        el.replaceChildren();
        id.renderButton(el, {
          type: "standard",
          theme: resolvedTheme === "dark" ? "filled_black" : "outline",
          size: "large",
          text: mode === "signup" ? "signup_with" : "continue_with",
          shape: "rectangular",
          logo_alignment: "center",
          // Google's button is 200-400 px wide; match the form's width.
          width: Math.round(Math.min(400, Math.max(200, el.offsetWidth))),
          locale: language,
        });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, resolvedTheme, language]);

  if (!CLIENT_ID || failed) return null;
  return (
    <div className="mt-6 space-y-5">
      <div ref={box} className="flex min-h-10 w-full justify-center [color-scheme:normal]" />
      <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-muted-foreground" aria-hidden>
        <span className="h-px flex-1 bg-border" />
        {t("auth.or")}
        <span className="h-px flex-1 bg-border" />
      </div>
    </div>
  );
}

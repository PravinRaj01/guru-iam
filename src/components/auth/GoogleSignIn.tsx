// "Continue with Google" above the email form (#168), then an "or" divider.
// What the member sees is the app's own outline button with Google's G, in
// the app's language (#203); Google's real button (Google Identity Services)
// lies over it, transparent, and takes the click, so sign-in still runs
// entirely through Google. The script loads only on this page and only when
// VITE_GOOGLE_CLIENT_ID is set; without it, or when the script is blocked,
// neither the button nor the divider shows.
//
// mode "confirm" is the same button without the divider, for proving it's the
// member before a password is added in Settings (#260).
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { GOOGLE_CLIENT_ID as CLIENT_ID } from "@/lib/googleClient";
import { cn } from "@/lib/utils";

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

/** Google's four-colour G, as its brand guidelines draw it. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5 shrink-0" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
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
  mode: "signin" | "signup" | "confirm";
  /** Gets Google's ID token, to send to POST /auth/google (or /auth/password). */
  onCredential: (credential: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const callback = useRef(onCredential);
  callback.current = onCredential;
  const { t, language } = useLanguage();
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);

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
          context: mode === "signup" ? "signup" : "signin",
          itp_support: true,
        });
        el.replaceChildren();
        id.renderButton(el, {
          type: "standard",
          theme: "outline",
          size: "large",
          text: mode === "signup" ? "signup_with" : "continue_with",
          shape: "rectangular",
          logo_alignment: "center",
          // Google's button is 200-400 px wide; match the form's width.
          width: Math.round(Math.min(400, Math.max(200, el.offsetWidth))),
          locale: language,
        });
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, language]);

  if (mode === "confirm" && (!CLIENT_ID || failed)) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t("auth.googleFailed")}
      </p>
    );
  }
  if (!CLIENT_ID || failed) return null;
  const label = mode === "signup" ? "auth.googleSignUp" : mode === "confirm" ? "settings.passwordConfirmGoogle" : "auth.googleContinue";
  return (
    <div className={mode === "confirm" ? undefined : "mt-6 space-y-5"}>
      <div className="group relative">
        {/* The face: hovering or focusing Google's button, which lies on top, lights it up. */}
        <div
          aria-hidden
          className={cn(
            "flex min-h-11 w-full items-center justify-center gap-3 rounded-lg border bg-background px-4 text-sm font-medium shadow-xs transition-colors",
            "group-hover:bg-accent group-hover:text-accent-foreground group-focus-within:ring-2 group-focus-within:ring-ring",
            !ready && "opacity-60",
          )}
        >
          <GoogleMark />
          {t(label)}
        </div>
        <div
          ref={box}
          className="absolute inset-0 flex items-center justify-center overflow-hidden opacity-0 [color-scheme:normal]"
        />
      </div>
      {mode !== "confirm" && (
        <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-muted-foreground" aria-hidden>
          <span className="h-px flex-1 bg-border" />
          {t("auth.or")}
          <span className="h-px flex-1 bg-border" />
        </div>
      )}
    </div>
  );
}

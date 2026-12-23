// The frame for the pages an emailed link opens (#145): the public header and
// one card in the middle, on the same calm background as sign-in.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { cn } from "@/lib/utils";

export function AccountLinkCard({
  icon: Icon,
  tone = "brand",
  busy = false,
  title,
  hint,
  children,
}: {
  icon: LucideIcon;
  tone?: "brand" | "success" | "destructive";
  /** Spins the icon while the page is working. */
  busy?: boolean;
  title: string;
  hint: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="min-h-dvh w-full bg-gradient-calm">
      <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-4 py-5 sm:py-6 lg:py-8">
        <PublicHeader />
        <main className="flex flex-1 items-center justify-center py-8">
          <section
            aria-busy={busy || undefined}
            aria-labelledby="account-link-title"
            className="w-full max-w-md rounded-xl border bg-card p-6 text-card-foreground shadow-soft sm:p-8"
          >
            <span
              className={cn(
                "flex h-11 w-11 items-center justify-center rounded-full",
                tone === "brand" && "bg-brand/10 text-brand",
                tone === "success" && "bg-success/10 text-success",
                tone === "destructive" && "bg-destructive/10 text-destructive",
              )}
            >
              <Icon className={cn("h-5 w-5", busy && "animate-spin")} aria-hidden />
            </span>
            <h1 id="account-link-title" className="mt-4 text-title font-semibold tracking-tight">
              {title}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{hint}</p>
            {children && <div className="mt-6">{children}</div>}
          </section>
        </main>
      </div>
    </div>
  );
}

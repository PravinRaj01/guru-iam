import type { LucideIcon } from "lucide-react";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { Link } from "react-router";
import { Wordmark } from "@/components/layout/Wordmark";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface LegalSection {
  id: string;
  title: string;
  icon: LucideIcon;
  body: React.ReactNode;
}

interface LegalPageProps {
  title: string;
  updated: string;
  intro: string;
  summary: string[];
  sections: LegalSection[];
  other: { to: string; label: string };
}

export const CONTACT_URL = "https://github.com/PravinRaj01/guru-iam/issues";

const card = "rounded-xl border bg-card text-card-foreground shadow-soft";

/**
 * Shared layout for /privacy and /terms (#131): readable without signing in.
 * The summary first, then the sections; on a desktop the contents list stays
 * beside them while reading.
 */
export function LegalPage({ title, updated, intro, summary, sections, other }: LegalPageProps) {
  return (
    <div className="min-h-screen w-full bg-gradient-calm">
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-5 sm:py-6">
        <Wordmark to="/auth" />
        <Link to={other.to} className="text-sm font-medium text-primary hover:underline">
          {other.label}
        </Link>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 pb-12">
        <div className="max-w-3xl space-y-2 pt-2">
          <h1 className="text-title font-semibold tracking-tight sm:text-3xl">{title}</h1>
          <p className="text-sm text-muted-foreground">Last updated {updated}</p>
          <p className="text-foreground/90">{intro}</p>
        </div>

        <section aria-labelledby="legal-summary" className={cn(card, "max-w-3xl border-primary/30 p-5")}>
          <h2 id="legal-summary" className="mb-3 text-heading font-semibold">In short</h2>
          <ul className="space-y-2">
            {summary.map((point) => (
              <li key={point} className="flex gap-3 text-sm text-foreground/90">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </section>

        <div className="space-y-6 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
          <nav aria-label="On this page" className={cn(card, "p-5 lg:sticky lg:top-4")}>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              On this page
            </h2>
            <ol className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-1">
              {sections.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="text-primary hover:underline">
                    {i + 1}. {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <div className="space-y-6">
            {sections.map(({ id, title: heading, icon: Icon, body }, i) => (
              <section key={id} id={id} aria-labelledby={`${id}-title`} className={cn(card, "scroll-mt-4 p-5")}>
                <h2 id={`${id}-title`} className="mb-3 flex items-center gap-3 text-heading font-semibold">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent">
                    <Icon className="h-4 w-4 text-brand" aria-hidden />
                  </span>
                  {i + 1}. {heading}
                </h2>
                <div className="space-y-3 text-sm leading-relaxed text-foreground/90 [&_a]:text-primary [&_a]:underline [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">
                  {body}
                </div>
              </section>
            ))}

            <section className={cn(card, "flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between")}>
              <div>
                <h2 className="font-semibold">Questions or a request?</h2>
                <p className="text-sm text-muted-foreground">
                  Open an issue on the project's{" "}
                  <a href={CONTACT_URL} className="text-primary underline" target="_blank" rel="noreferrer">
                    GitHub page
                  </a>
                  . Don't include personal details there; we'll reply and arrange a private channel.
                </p>
              </div>
              <Button asChild variant="outline" className="shrink-0">
                <Link to="/auth">
                  <ArrowLeft className="mr-2 h-4 w-4" />
                  Back to sign in
                </Link>
              </Button>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}

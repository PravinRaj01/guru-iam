import type { LucideIcon } from "lucide-react";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import StorageImage from "@/components/StorageImage";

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

export const CONTACT_URL = "https://github.com/PravinRaj01/iam-sober/issues";

/** Shared layout for /privacy and /terms: readable without signing in. */
export function LegalPage({ title, updated, intro, summary, sections, other }: LegalPageProps) {
  return (
    <div className="min-h-screen w-full bg-gradient-calm">
      <header className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4">
        <Link to="/auth" className="flex items-center gap-2">
          <StorageImage bucket="logos" path="logo.webp" alt="" className="h-9 w-9" />
          <span className="font-alfa-slab text-lg text-teal-600">i am sober.</span>
        </Link>
        <Link to={other.to} className="text-sm font-medium text-primary hover:underline">
          {other.label}
        </Link>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 pb-12">
        <div className="space-y-2 pt-2">
          <h1 className="text-3xl font-bold tracking-tight text-foreground">{title}</h1>
          <p className="text-sm text-muted-foreground">Last updated {updated}</p>
          <p className="text-foreground/90">{intro}</p>
        </div>

        <Card className="border-primary/30 bg-card/80 p-5 backdrop-blur-xl">
          <h2 className="mb-3 text-lg font-semibold text-foreground">In short</h2>
          <ul className="space-y-2">
            {summary.map((point) => (
              <li key={point} className="flex gap-3 text-sm text-foreground/90">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </Card>

        <nav aria-label="On this page" className="rounded-lg border border-border/50 bg-card/60 p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            On this page
          </h2>
          <ol className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {sections.map((s, i) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="text-primary hover:underline">
                  {i + 1}. {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        {sections.map(({ id, title: heading, icon: Icon, body }, i) => (
          <Card
            key={id}
            id={id}
            className="scroll-mt-4 border-border/50 bg-card/80 p-5 backdrop-blur-xl"
          >
            <h2 className="mb-3 flex items-center gap-3 text-lg font-semibold text-foreground">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                <Icon className="h-4 w-4 text-primary" aria-hidden />
              </span>
              {i + 1}. {heading}
            </h2>
            <div className="space-y-3 text-sm leading-relaxed text-foreground/90 [&_a]:text-primary [&_a]:underline [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">
              {body}
            </div>
          </Card>
        ))}

        <Card className="flex flex-col gap-4 border-border/50 bg-card/80 p-5 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold text-foreground">Questions or a request?</h2>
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
        </Card>
      </main>
    </div>
  );
}

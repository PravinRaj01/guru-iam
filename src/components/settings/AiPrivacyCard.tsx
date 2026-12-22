// Settings → AI and privacy (AI_PLAN.md §9a): what the shared models receive,
// what is removed first and what isn't, and what each provider's terms say.
// Keep it in step with §9a when a chain, a feature or a provider's terms change.
import { useState } from "react";
import { ChevronDown, ExternalLink, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

// What each part puts in its prompt (backend/app/services/ai/features.py,
// proactive.py, agent.py). Keep it in step when a prompt changes.
const SENT: [string, string][] = [
  ["Coach", "your message, the last 10 messages, and the records it looks up for you, under your display name"],
  ["Journal, trigger and coping checks", "the text you wrote"],
  ["Motivation and goal ideas", "your days sober, what you're recovering from, your goal titles and recent mood and urge levels"],
  ["Wearables", "your latest reading and the last 7 days' averages, with your average urge"],
  ["Check-ins from the coach", "what the app noticed, such as missed days or a lower mood, and your display name"],
  ["Community posts and comments", "the text, checked before it's shown"],
  ["Voice notes", "the recording"],
];

// Checked 2026-12-17 against each page below.
const TERMS = [
  {
    name: "Google Gemini (free quota)",
    says: "May use what's sent, and the replies, to improve Google's products. Human reviewers may read it after it's disconnected from the account. Google advises against sending sensitive information.",
    href: "https://aistudio.google.com/docs/terms",
  },
  {
    name: "Groq",
    says: "Doesn't keep requests by default, except logs kept for up to 30 days when it troubleshoots a failure or looks into abuse.",
    href: "https://console.groq.com/docs/your-data",
  },
  {
    name: "SEA-LION",
    says: "May use what's sent to provide, develop and improve its services. Its terms don't say how long it's kept.",
    href: "https://sea-lion.ai/terms-of-use",
  },
];

function Region({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

export function AiPrivacyCard() {
  const [termsOpen, setTermsOpen] = useState(false);
  return (
    <Card className="bg-card/50 backdrop-blur-lg border-border/50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5" />
          AI and privacy
        </CardTitle>
        <CardDescription>What the AI receives, and where it goes.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <Region title="Who answers">
          <p className="text-sm text-muted-foreground">
            Groq and Google Gemini answer most requests, each standing in when the other is busy. Chats in Malay or
            Tamil go to SEA-LION first. All three are used on their free tiers.
          </p>
          <p className="text-sm text-muted-foreground">
            Groq&apos;s free tier allows 100 requests a day per model, shared by everyone using the app. On a busy day
            the coach moves on to Gemini, which can take several seconds longer. Your own model, below, has its own
            limits that no one else uses.
          </p>
        </Region>

        <Region title="What each part sends">
          <ul className="space-y-1.5 text-sm">
            {SENT.map(([part, what]) => (
              <li key={part}>
                <span className="font-medium">{part}:</span> <span className="text-muted-foreground">{what}.</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">Your email and account id are never sent.</p>
        </Region>

        <Region title="What's removed first, and what isn't">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>Emails and phone numbers in what you write are replaced before anything is sent.</li>
            <li>Names inside what you write aren't removed.</li>
            <li>Voice notes can't be cleaned first: the recording goes to Groq as it is.</li>
            <li>The free tiers' own terms apply, and Google may use what reaches its free quota.</li>
          </ul>
        </Region>

        <Collapsible open={termsOpen} onOpenChange={setTermsOpen}>
          <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 rounded-md text-left text-sm font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            What each provider's terms say
            <ChevronDown
              className={`h-4 w-4 shrink-0 transition-transform ${termsOpen ? "rotate-180" : ""}`}
              aria-hidden
            />
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-3 pt-3">
            {TERMS.map((t) => (
              <div key={t.name} className="text-sm">
                <p className="font-medium">{t.name}</p>
                <p className="text-muted-foreground">{t.says}</p>
                <a
                  href={t.href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs underline underline-offset-2 text-muted-foreground hover:text-foreground"
                >
                  Read the terms <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">Checked 17 December 2026.</p>
          </CollapsibleContent>
        </Collapsible>

        <p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
          Want your messages off the shared models?{" "}
          <a href="#ai-model" className="font-medium text-primary underline underline-offset-2">
            Use your own model
          </a>{" "}
          in "AI model" below.
        </p>
      </CardContent>
    </Card>
  );
}

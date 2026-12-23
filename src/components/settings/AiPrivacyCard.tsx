// Settings → AI and privacy (AI_PLAN.md §9a): what the shared models receive,
// what is removed first and what isn't, and what each provider's terms say.
// Keep it in step with §9a when a chain, a feature or a provider's terms change,
// in all three languages (#165).
import { useState } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import { Section } from "@/components/blocks/Section";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useLanguage } from "@/contexts/LanguageContext";
import type { TranslationKey } from "@guru/shared/i18n";

// What each part puts in its prompt (backend/app/services/ai/features.py,
// proactive.py, agent.py). Keep it in step when a prompt changes.
const SENT: [TranslationKey, TranslationKey][] = [
  ["aiPrivacy.sent.coach", "aiPrivacy.sent.coachWhat"],
  ["aiPrivacy.sent.journal", "aiPrivacy.sent.journalWhat"],
  ["aiPrivacy.sent.motivation", "aiPrivacy.sent.motivationWhat"],
  ["aiPrivacy.sent.wearables", "aiPrivacy.sent.wearablesWhat"],
  ["aiPrivacy.sent.checkIns", "aiPrivacy.sent.checkInsWhat"],
  ["aiPrivacy.sent.community", "aiPrivacy.sent.communityWhat"],
  ["aiPrivacy.sent.voice", "aiPrivacy.sent.voiceWhat"],
];

const REMOVED: TranslationKey[] = ["aiPrivacy.removed1", "aiPrivacy.removed2", "aiPrivacy.removed3", "aiPrivacy.removed4"];

// Checked 2026-12-17 against each page below. Brand names stay as they are;
// the Gemini row is translated because it names the free quota.
const TERMS: { name: string; nameKey?: TranslationKey; says: TranslationKey; href: string }[] = [
  { name: "Google Gemini", nameKey: "aiPrivacy.terms.gemini", says: "aiPrivacy.terms.geminiSays", href: "https://aistudio.google.com/docs/terms" },
  { name: "Groq", says: "aiPrivacy.terms.groqSays", href: "https://console.groq.com/docs/your-data" },
  { name: "SEA-LION", says: "aiPrivacy.terms.sealionSays", href: "https://sea-lion.ai/terms-of-use" },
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
  const { t } = useLanguage();
  const [termsOpen, setTermsOpen] = useState(false);
  // The link sits wherever the language puts it in the sentence.
  const [beforeLink, afterLink = ""] = t("aiPrivacy.ownModel").split("{link}");
  return (
    <Section id="ai-privacy" title={t("aiPrivacy.title")} description={t("aiPrivacy.desc")}>
      <div className="space-y-5">
        <Region title={t("aiPrivacy.whoAnswers")}>
          <p className="text-sm text-muted-foreground">{t("aiPrivacy.whoAnswers1")}</p>
          <p className="text-sm text-muted-foreground">{t("aiPrivacy.whoAnswers2")}</p>
        </Region>

        <Region title={t("aiPrivacy.sends")}>
          <ul className="space-y-1.5 text-sm">
            {SENT.map(([part, what]) => (
              <li key={part}>
                <span className="font-medium">{t(part)}:</span> <span className="text-muted-foreground">{t(what)}.</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">{t("aiPrivacy.neverSent")}</p>
        </Region>

        <Region title={t("aiPrivacy.removed")}>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            {REMOVED.map((key) => (
              <li key={key}>{t(key)}</li>
            ))}
          </ul>
        </Region>

        <Collapsible open={termsOpen} onOpenChange={setTermsOpen}>
          <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 rounded-md text-left text-sm font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            {t("aiPrivacy.terms")}
            <ChevronDown
              className={`h-4 w-4 shrink-0 transition-transform ${termsOpen ? "rotate-180" : ""}`}
              aria-hidden
            />
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-3 pt-3">
            {TERMS.map((term) => (
              <div key={term.href} className="text-sm">
                <p className="font-medium">{term.nameKey ? t(term.nameKey) : term.name}</p>
                <p className="text-muted-foreground">{t(term.says)}</p>
                <a
                  href={term.href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs underline underline-offset-2 text-muted-foreground hover:text-foreground"
                >
                  {t("aiPrivacy.readTerms")} <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">{t("aiPrivacy.checked")}</p>
          </CollapsibleContent>
        </Collapsible>

        <p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
          {beforeLink}
          <a href="#ai-model" className="font-medium text-primary underline underline-offset-2">
            {t("aiPrivacy.ownModelLink")}
          </a>
          {afterLink}
        </p>
      </div>
    </Section>
  );
}

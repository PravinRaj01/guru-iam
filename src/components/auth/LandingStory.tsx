// The landing story beside the sign-in form (#203). On a desktop it scrolls
// with the page while the form column stays put; on a phone it follows the
// form. It has no box of its own: it sits on the page background (#207). Every line describes something the app really does: no numbers or
// quotes that aren't the member's own.
import { Link } from "react-router";
import {
  ArrowRight,
  BellOff,
  BookHeart,
  Bot,
  CalendarCheck,
  ChevronDown,
  Download,
  EyeOff,
  HeartHandshake,
  Languages,
  MoonStar,
  ShieldCheck,
  Target,
  UserRound,
  Users,
  Watch,
  Wind,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import type { TranslationKey } from "@/i18n";
import { cn } from "@/lib/utils";

type Item = { icon: LucideIcon; title: TranslationKey; text: TranslationKey; tone: string };

// Several hues from the theme, so the page isn't teal from top to bottom.
const FEATURES: Item[] = [
  { icon: CalendarCheck, title: "landing.feature.checkin", text: "landing.feature.checkinText", tone: "bg-success/15 text-success" },
  { icon: BookHeart, title: "landing.feature.journal", text: "landing.feature.journalText", tone: "bg-chart-2/15 text-chart-2" },
  { icon: Target, title: "landing.feature.goals", text: "landing.feature.goalsText", tone: "bg-warning/15 text-warning-strong" },
  { icon: Wind, title: "landing.feature.coping", text: "landing.feature.copingText", tone: "bg-chart-4/15 text-chart-4" },
  { icon: Bot, title: "landing.feature.coach", text: "landing.feature.coachText", tone: "bg-brand/15 text-brand" },
  { icon: Users, title: "landing.feature.community", text: "landing.feature.communityText", tone: "bg-chart-5/15 text-chart-5" },
];

const STEPS: { title: TranslationKey; text: TranslationKey }[] = [
  { title: "landing.step1", text: "landing.step1Text" },
  { title: "landing.step2", text: "landing.step2Text" },
  { title: "landing.step3", text: "landing.step3Text" },
];

const PRIVACY: Item[] = [
  { icon: UserRound, title: "landing.privacy.name", text: "landing.privacy.nameText", tone: "bg-brand/15 text-brand" },
  { icon: EyeOff, title: "landing.privacy.anonymous", text: "landing.privacy.anonymousText", tone: "bg-chart-2/15 text-chart-2" },
  { icon: BellOff, title: "landing.privacy.discreet", text: "landing.privacy.discreetText", tone: "bg-warning/15 text-warning-strong" },
  { icon: ShieldCheck, title: "landing.privacy.ai", text: "landing.privacy.aiText", tone: "bg-success/15 text-success" },
];

const PHONE: Item[] = [
  { icon: Download, title: "landing.phone.install", text: "landing.phone.installText", tone: "bg-brand/15 text-brand" },
  { icon: MoonStar, title: "landing.phone.reminders", text: "landing.phone.remindersText", tone: "bg-chart-4/15 text-chart-4" },
  { icon: Watch, title: "landing.phone.wearables", text: "landing.phone.wearablesText", tone: "bg-chart-5/15 text-chart-5" },
];

// The same sentence in each language the coach speaks. Shown as written, not translated.
const VOICES: { lang: "en" | "ms" | "ta"; tag: string; text: string }[] = [
  { lang: "en", tag: "EN", text: "I got through today." },
  { lang: "ms", tag: "BM", text: "Saya berjaya melalui hari ini." },
  { lang: "ta", tag: "தமிழ்", text: "இன்றைய நாளை நான் கடந்துவிட்டேன்." },
];

// On a desktop every part of the story is a slide of the same height: a
// little taller than the card on the left, and centred beside it when it's the
// one in view. The page snaps gently to each (#209).
const SLIDE = "lg:flex lg:min-h-[min(calc(100dvh-8rem),46rem)] lg:snap-center lg:flex-col lg:justify-center";

function Region({
  section,
  id,
  title,
  hint,
  children,
}: {
  section: string;
  id: string;
  title: TranslationKey;
  hint: TranslationKey;
  children: React.ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <section
      id={section}
      data-chapter=""
      aria-labelledby={id}
      className={cn("scroll-mt-6 rounded-2xl border bg-card/90 p-6 shadow-soft backdrop-blur-sm sm:p-8 lg:p-10", SLIDE)}
    >
      <h2 id={id} className="text-title font-semibold tracking-tight">
        {t(title)}
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t(hint)}</p>
      <div className="mt-6">{children}</div>
    </section>
  );
}

function ItemGrid({ items, columns = "sm:grid-cols-2" }: { items: Item[]; columns?: string }) {
  const { t } = useLanguage();
  return (
    <ul className={cn("grid gap-5", columns)}>
      {items.map(({ icon: Icon, title, text, tone }) => (
        <li key={title} className="flex gap-3">
          <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", tone)}>
            <Icon className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="font-medium leading-snug">{t(title)}</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t(text)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A picture of the dashboard's day counter, the heart of the app. */
function CounterPreview() {
  const { t } = useLanguage();
  return (
    <figure className="relative w-full max-w-sm overflow-hidden rounded-2xl border border-warning/30 bg-card p-6 shadow-raised">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-linear-to-br from-warning/15 via-transparent to-success/15" />
      <div className="relative">
        <span className="rounded-full border bg-background/70 px-2 py-0.5 text-xs text-muted-foreground">{t("landing.preview")}</span>
        <p className="mt-4 text-sm font-medium uppercase tracking-wide text-muted-foreground">{t("landing.previewLabel")}</p>
        <p className="bg-linear-to-b from-warning to-warning-strong bg-clip-text pb-1 text-7xl font-bold leading-none tracking-tight tabular-nums text-transparent">
          60
        </p>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full w-1/2 rounded-full bg-linear-to-r from-warning to-success" />
        </div>
        <figcaption className="mt-2 text-sm text-muted-foreground">{t("landing.previewNext")}</figcaption>
      </div>
    </figure>
  );
}

export function LandingStory({ onStart }: { onStart: () => void }) {
  const { t } = useLanguage();
  return (
    <div id="about-guru" role="region" aria-label={t("landing.label")} className="scroll-mt-4">
      {/* lg:py-16 centres the first and last slides in the window. */}
      <div className="space-y-6 pb-10 sm:pb-12 lg:space-y-8 lg:py-16">
        {/* Hero */}
        <header className={cn("pb-4 pt-4 lg:py-0", SLIDE)}>
          <div className="flex flex-col gap-8 xl:flex-row xl:items-center xl:justify-between">
            <div className="max-w-xl space-y-5">
              <span className="flex h-20 w-20 items-center justify-center rounded-full bg-card/90 shadow-soft">
                <img src="/logos/logo.webp" alt="" className="h-12 w-12" decoding="async" />
              </span>
              <h2 className="font-alfa-slab text-4xl leading-tight text-foreground sm:text-display">{t("auth.tagline")}</h2>
              <p className="text-body leading-relaxed text-foreground/85">{t("landing.intro")}</p>
            </div>
            <CounterPreview />
          </div>
          <a
            href="#landing-features"
            className="mx-auto mt-6 flex w-fit items-center gap-1.5 rounded-full bg-card/80 px-3 py-1.5 text-sm text-muted-foreground shadow-soft hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:mt-10"
          >
            {t("landing.scroll")}
            <ChevronDown className="h-4 w-4 motion-safe:animate-bounce" aria-hidden />
          </a>
        </header>

        <Region section="landing-features" id="landing-features-title" title="landing.featuresTitle" hint="landing.featuresHint">
          <ItemGrid items={FEATURES} />
        </Region>

        <Region section="landing-how" id="landing-how-title" title="landing.howTitle" hint="landing.howHint">
          <ol className="grid gap-5 md:grid-cols-3">
            {STEPS.map(({ title, text }, index) => (
              <li key={title} className="flex gap-3 md:flex-col">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                  {index + 1}
                </span>
                <div>
                  <h3 className="font-medium leading-snug">{t(title)}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t(text)}</p>
                </div>
              </li>
            ))}
          </ol>
        </Region>

        <Region section="landing-languages" id="landing-languages-title" title="landing.languagesTitle" hint="landing.languagesHint">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-chart-2/15 text-chart-2">
              <Languages className="h-5 w-5" aria-hidden />
            </span>
            <ul className="flex min-w-0 flex-1 flex-col gap-2 lg:gap-3">
              {VOICES.map(({ lang, tag, text }, index) => (
                <li
                  key={lang}
                  lang={lang}
                  className={cn(
                    "flex w-fit max-w-full items-center gap-2 rounded-2xl rounded-tl-sm border bg-background/80 px-3 py-2 text-sm lg:px-4 lg:py-3 lg:text-base",
                    index === 1 && "ml-4",
                    index === 2 && "ml-8",
                  )}
                >
                  <span className="rounded-full bg-muted px-1.5 text-[11px] font-medium text-muted-foreground">{tag}</span>
                  {text}
                </li>
              ))}
            </ul>
          </div>
        </Region>

        <Region section="landing-privacy" id="landing-privacy-title" title="landing.privacyTitle" hint="landing.privacyHint">
          <ItemGrid items={PRIVACY} />
        </Region>

        <Region section="landing-phone" id="landing-phone-title" title="landing.phoneTitle" hint="landing.phoneHint">
          <ItemGrid items={PHONE} columns="md:grid-cols-3" />
          <Link
            to="/install"
            className="mt-5 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("landing.phoneLink")}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </Region>

        {/* Back to the form, now that they've read it. */}
        <section
          id="landing-start"
          data-chapter=""
          aria-labelledby="landing-start-title"
          className={cn("scroll-mt-6 rounded-2xl bg-band p-6 text-band-foreground shadow-soft sm:p-8 lg:p-10", SLIDE)}>
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:justify-center lg:gap-8 lg:text-center">
            <div className="flex items-start gap-3 lg:flex-col lg:items-center lg:gap-5">
              <HeartHandshake className="mt-0.5 h-6 w-6 shrink-0 lg:mt-0 lg:h-12 lg:w-12" aria-hidden />
              <div>
                <h2 id="landing-start-title" className="text-title font-semibold tracking-tight lg:text-3xl">
                  {t("landing.startTitle")}
                </h2>
                <p className="mt-1 text-sm text-band-muted-foreground">{t("landing.startHint")}</p>
              </div>
            </div>
            <Button type="button" className="min-h-11 shrink-0 lg:min-w-56" onClick={onStart}>
              {t("landing.startButton")}
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}

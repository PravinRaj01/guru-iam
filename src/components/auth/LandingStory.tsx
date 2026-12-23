// The landing story beside the sign-in form (#203, #213). On a desktop it's a
// run of slides in its own scroll area: no cards, straight on the page
// background, fading out at the top and bottom edges, with the form column
// still beside it. On a phone it follows the form down the page.
// Every line describes something the app really does: no numbers or quotes
// that aren't the member's own.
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
  MoonStar,
  ShieldCheck,
  Target,
  UserRound,
  Users,
  Watch,
  Wind,
  type LucideIcon,
} from "lucide-react";
import { CHAPTERS, STORY_ID } from "@/components/auth/storyProgress";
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
const VOICES: { lang: "en" | "ms" | "ta"; tag: string; text: string; tone: string }[] = [
  { lang: "en", tag: "EN", text: "I got through today.", tone: "border-brand/25 bg-brand/10" },
  { lang: "ms", tag: "BM", text: "Saya berjaya melalui hari ini.", tone: "border-chart-2/25 bg-chart-2/10" },
  { lang: "ta", tag: "தமிழ்", text: "இன்றைய நாளை நான் கடந்துவிட்டேன்.", tone: "border-chart-4/25 bg-chart-4/10" },
];

// On a desktop every slide is the height of the story's scroll area (--slide,
// set on the page), so one fills the view at a time and snaps gently into place.
const SLIDE = "py-12 lg:flex lg:min-h-(--slide) lg:snap-center lg:flex-col lg:justify-center lg:px-2 lg:py-16";

function Slide({ index, children, className }: { index: number; children: React.ReactNode; className?: string }) {
  const { id } = CHAPTERS[index];
  return (
    <section id={id} data-chapter="" aria-labelledby={`${id}-title`} className={cn("relative scroll-mt-6", SLIDE, className)}>
      {children}
    </section>
  );
}

/** The slide's number, icon and heading: "02 / 06", then the title and one line. */
function SlideHeading({ index, hint }: { index: number; hint: TranslationKey }) {
  const { t } = useLanguage();
  const { id, title, icon: Icon, tone } = CHAPTERS[index];
  const number = (n: number) => String(n).padStart(2, "0");
  return (
    <header>
      <div className="flex items-center gap-3">
        <span className={cn("flex h-10 w-10 items-center justify-center rounded-xl", tone)}>
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <span className="text-sm font-semibold tabular-nums tracking-wide text-muted-foreground">
          {number(index + 1)} / {number(CHAPTERS.length)}
        </span>
      </div>
      <h2 id={`${id}-title`} className="mt-4 text-3xl font-semibold leading-tight tracking-tight text-foreground sm:text-4xl">
        {t(title)}
      </h2>
      <p className="mt-3 max-w-2xl text-body leading-relaxed text-muted-foreground">{t(hint)}</p>
    </header>
  );
}

function ItemGrid({ items, columns = "sm:grid-cols-2" }: { items: Item[]; columns?: string }) {
  const { t } = useLanguage();
  return (
    <ul className={cn("grid gap-x-8 gap-y-7", columns)}>
      {items.map(({ icon: Icon, title, text, tone }) => (
        <li key={title} className="flex gap-4">
          <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl", tone)}>
            <Icon className="h-6 w-6" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="font-semibold leading-snug text-foreground">{t(title)}</h3>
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

/** A phone showing Guru's real daily reminder on its lock screen. Decorative. */
function PhonePreview() {
  const { t } = useLanguage();
  return (
    <div aria-hidden className="relative mx-auto w-52 shrink-0">
      <div aria-hidden className="absolute -inset-6 rounded-full bg-chart-5/15 blur-2xl" />
      <div className="relative flex h-[25rem] flex-col rounded-[2.5rem] border-[6px] border-foreground/85 bg-gradient-calm p-3 shadow-raised">
        <div className="mx-auto h-4 w-20 rounded-full bg-foreground/85" />
        <p className="mt-8 text-center text-4xl font-semibold tabular-nums text-foreground">9:00</p>
        <div className="mt-8 rounded-2xl bg-card/90 p-3 text-left shadow-soft backdrop-blur-sm">
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <img src="/logos/logo.webp" alt="" className="h-4 w-4" decoding="async" />
            <span className="font-medium text-foreground">Guru</span>
            <span className="ml-auto">{t("landing.phone.mockNow")}</span>
          </div>
          <p className="mt-1.5 text-xs font-semibold text-foreground">{t("landing.phone.mockTitle")}</p>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{t("landing.phone.mockBody")}</p>
        </div>
        <div className="mt-auto mb-2 flex items-center justify-between rounded-2xl bg-card/70 px-3 py-2 backdrop-blur-sm">
          <span className="text-[11px] text-muted-foreground">{t("landing.previewLabel")}</span>
          <span className="text-lg font-bold tabular-nums text-warning-strong">60</span>
        </div>
      </div>
    </div>
  );
}

export function LandingStory({
  scrollable,
  onStart,
  onSignIn,
}: {
  /** Desktop: the story scrolls on its own, so it takes keyboard focus. */
  scrollable: boolean;
  onStart: () => void;
  onSignIn: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div
      id={STORY_ID}
      role="region"
      aria-label={t("landing.label")}
      tabIndex={scrollable ? 0 : undefined}
      className={cn(
        "min-w-0 scroll-mt-4 rounded-3xl outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40",
        "lg:h-(--slide) lg:snap-y lg:snap-proximity lg:overflow-y-auto lg:overscroll-contain",
        "lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden",
        // The top and bottom 4.5rem fade into the page background.
        "lg:[mask-image:linear-gradient(to_bottom,transparent,black_4.5rem,black_calc(100%-4.5rem),transparent)]",
        "lg:[-webkit-mask-image:linear-gradient(to_bottom,transparent,black_4.5rem,black_calc(100%-4.5rem),transparent)]",
      )}
    >
      {/* Hero */}
      <header className={cn("pt-4", SLIDE)}>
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
          href={`#${CHAPTERS[0].id}`}
          className="mx-auto mt-8 flex w-fit items-center gap-1.5 rounded-full bg-card/80 px-3 py-1.5 text-sm text-muted-foreground shadow-soft hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:mt-12"
        >
          {t("landing.scroll")}
          <ChevronDown className="h-4 w-4 motion-safe:animate-bounce" aria-hidden />
        </a>
      </header>

      <Slide index={0}>
        <SlideHeading index={0} hint="landing.featuresHint" />
        <div className="mt-10">
          <ItemGrid items={FEATURES} columns="sm:grid-cols-2 2xl:grid-cols-3" />
        </div>
      </Slide>

      <Slide index={1}>
        <SlideHeading index={1} hint="landing.howHint" />
        <div className="relative mt-12">
          {/* The thread between the three steps. */}
          <div aria-hidden className="absolute left-6 right-6 top-6 hidden h-0.5 rounded-full bg-linear-to-r from-success via-brand to-chart-2 opacity-50 md:block" />
          <ol className="relative grid gap-10 md:grid-cols-3 md:gap-8">
            {STEPS.map(({ title, text }, index) => (
              <li key={title} className="relative flex gap-4 md:flex-col">
                <span className="relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-background text-lg font-bold text-success shadow-soft ring-2 ring-success">
                  {index + 1}
                </span>
                <div>
                  <h3 className="text-lg font-semibold leading-snug text-foreground">{t(title)}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t(text)}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </Slide>

      <Slide index={2}>
        <SlideHeading index={2} hint="landing.languagesHint" />
        <ul className="mt-10 flex flex-col gap-4">
          {VOICES.map(({ lang, tag, text, tone }, index) => (
            <li
              key={lang}
              lang={lang}
              className={cn(
                "flex w-fit max-w-full items-center gap-3 rounded-3xl rounded-tl-md border px-5 py-3.5 text-lg text-foreground shadow-soft lg:text-xl",
                tone,
                index === 1 && "sm:ml-12",
                index === 2 && "sm:ml-24",
              )}
            >
              <span className="rounded-full bg-background/80 px-2 py-0.5 text-xs font-semibold text-muted-foreground">{tag}</span>
              {text}
            </li>
          ))}
        </ul>
      </Slide>

      <Slide index={3} className="lg:overflow-hidden">
        {/* A large, faint shield behind the slide. */}
        <ShieldCheck aria-hidden className="pointer-events-none absolute -right-10 top-1/2 hidden h-72 w-72 -translate-y-1/2 text-chart-4/10 lg:block" />
        <div className="relative">
          <SlideHeading index={3} hint="landing.privacyHint" />
          <div className="mt-10 max-w-3xl">
            <ItemGrid items={PRIVACY} />
          </div>
        </div>
      </Slide>

      <Slide index={4}>
        <div className="flex flex-col gap-10 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0 flex-1">
            <SlideHeading index={4} hint="landing.phoneHint" />
            <div className="mt-10">
              <ItemGrid items={PHONE} columns="" />
            </div>
            <Link
              to="/install"
              className="mt-8 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("landing.phoneLink")}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
          <PhonePreview />
        </div>
      </Slide>

      {/* The end: back to the form, now that they've read it. */}
      <Slide index={5} className="items-center text-center lg:items-center">
        <div className="relative mx-auto flex h-28 w-28 items-center justify-center">
          <span aria-hidden className="absolute inset-0 rounded-full bg-brand/25 blur-2xl" />
          <span className="relative flex h-24 w-24 items-center justify-center rounded-full bg-card shadow-raised">
            <img src="/logos/logo.webp" alt="" className="h-14 w-14" decoding="async" />
          </span>
        </div>
        <h2 id={`${CHAPTERS[5].id}-title`} className="mt-8 font-alfa-slab text-4xl leading-tight text-foreground sm:text-display">
          {t("landing.startTitle")}
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-body leading-relaxed text-muted-foreground">{t("landing.startHint")}</p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button type="button" size="lg" className="min-h-12 gap-2 px-8 text-base shadow-raised" onClick={onStart}>
            {t("landing.startButton")}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Button>
          <Button type="button" variant="ghost" size="lg" className="h-auto min-h-12 max-w-full flex-wrap whitespace-normal text-base" onClick={onSignIn}>
            {t("auth.hasAccount")} <span className="font-semibold text-primary">{t("auth.toSignIn")}</span>
          </Button>
        </div>
      </Slide>
    </div>
  );
}

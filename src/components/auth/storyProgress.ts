// What the landing page's left column needs to follow the story (#209, #213):
// the story's sections in order, with their icon and colour, and how far the
// visitor has scrolled through them.
import { useEffect, useState } from "react";
import { HeartHandshake, Languages, LayoutGrid, ListChecks, ShieldCheck, Smartphone, type LucideIcon } from "lucide-react";
import type { TranslationKey } from "@guru/shared/i18n";

/** The story's element: it scrolls on its own, and is only shown on a desktop (#215). */
export const STORY_ID = "about-guru";

export const storyElement = () => document.getElementById(STORY_ID);

// The story's sections, in order. The brief on the left lists them and marks
// the one in view; reaching the last opens the form. Each keeps one hue from
// the theme, used by its slide and its line in the brief.
export const CHAPTERS: { id: string; title: TranslationKey; icon: LucideIcon; tone: string; bar: string }[] = [
  { id: "landing-features", title: "landing.featuresTitle", icon: LayoutGrid, tone: "bg-brand/15 text-brand", bar: "bg-brand" },
  { id: "landing-how", title: "landing.howTitle", icon: ListChecks, tone: "bg-success/15 text-success", bar: "bg-success" },
  { id: "landing-languages", title: "landing.languagesTitle", icon: Languages, tone: "bg-chart-2/15 text-chart-2", bar: "bg-chart-2" },
  { id: "landing-privacy", title: "landing.privacyTitle", icon: ShieldCheck, tone: "bg-chart-4/15 text-chart-4", bar: "bg-chart-4" },
  { id: "landing-phone", title: "landing.phoneTitle", icon: Smartphone, tone: "bg-chart-5/15 text-chart-5", bar: "bg-chart-5" },
  { id: "landing-start", title: "landing.startTitle", icon: HeartHandshake, tone: "bg-warning/15 text-warning-strong", bar: "bg-warning" },
];

export const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

export const scrollBehavior = (): ScrollBehavior => (reducedMotion() ? "auto" : "smooth");

/** Scrolls the story (desktop) to its top or its end. */
export const scrollStory = (to: "top" | "end") => {
  const story = storyElement();
  story?.scrollTo?.({ top: to === "top" ? 0 : story.scrollHeight, behavior: scrollBehavior() });
};

/**
 * How many of the story's chapters have reached the reading line, 45% down
 * the story's own scroll area. CHAPTERS.length means the end: the last chapter
 * is in view, or the story can't scroll any further. Desktop only.
 */
export function useStoryProgress(enabled: boolean) {
  const [passed, setPassed] = useState(0);

  useEffect(() => {
    const story = enabled ? storyElement() : null;
    if (!story) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const box = story.getBoundingClientRect();
      const view = story.clientHeight || box.height;
      const scrollable = story.scrollHeight > story.clientHeight + 1;
      // The last sections may never reach 45% before the story runs out. Over
      // the last 55% of a screen of scrolling the line slides down to the
      // bottom edge, so they still light up one by one.
      const left = scrollable ? story.scrollHeight - (story.scrollTop + story.clientHeight) : Infinity;
      const line = box.top + view * 0.45 + Math.max(0, view * 0.55 - left);
      let count = 0;
      story.querySelectorAll<HTMLElement>("[data-chapter]").forEach((el) => {
        if (el.getBoundingClientRect().top <= line) count += 1;
      });
      setPassed(scrollable && left <= 2 ? CHAPTERS.length : count);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    story.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      story.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [enabled]);

  return passed;
}

// What the landing page's left column needs to follow the story (#209): the
// story's sections in order, and how far the visitor has scrolled through them.
import { useEffect, useState } from "react";
import type { TranslationKey } from "@/i18n";

// The story's sections, in order. The brief on the left lists them and marks
// the one in view; reaching the last opens the form (#209).
export const CHAPTERS: { id: string; title: TranslationKey }[] = [
  { id: "landing-features", title: "landing.featuresTitle" },
  { id: "landing-how", title: "landing.howTitle" },
  { id: "landing-languages", title: "landing.languagesTitle" },
  { id: "landing-privacy", title: "landing.privacyTitle" },
  { id: "landing-phone", title: "landing.phoneTitle" },
  { id: "landing-start", title: "landing.startTitle" },
];

export const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

export const scrollBehavior = (): ScrollBehavior => (reducedMotion() ? "auto" : "smooth");

/**
 * How many of the story's chapters have reached the reading line (45% down the
 * window). CHAPTERS.length means the end: the last chapter is in view, or the
 * page can't scroll any further.
 */
export function useStoryProgress(enabled: boolean) {
  const [passed, setPassed] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const view = window.innerHeight;
      const page = document.documentElement;
      const scrollable = page.scrollHeight > view;
      // The last few sections can all fit in the final screenful and never
      // reach 45%. Over the last 55% of a screen of scrolling the line slides
      // down to the bottom edge, so they still light up one by one.
      const left = scrollable ? page.scrollHeight - (window.scrollY + view) : Infinity;
      const line = view * 0.45 + Math.max(0, view * 0.55 - left);
      let count = 0;
      document.querySelectorAll<HTMLElement>("[data-chapter]").forEach((el) => {
        if (el.getBoundingClientRect().top <= line) count += 1;
      });
      setPassed(scrollable && left <= 2 ? CHAPTERS.length : count);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [enabled]);

  return passed;
}

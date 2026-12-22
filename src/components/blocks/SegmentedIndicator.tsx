// The highlight behind the active item of a segmented bar (#159). It slides to
// the item instead of jumping, and with `memoryKey` it starts where it was on
// the last page, so it also slides when a tab is a link to another page.
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { cn } from "@/lib/utils";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where each remembered bar's highlight was last, by memoryKey. */
const memory = new Map<string, Box>();

/** Section links, Radix tabs and toggle buttons each mark the active item their own way. */
const ACTIVE = '[aria-current="page"], [data-state="active"], [aria-pressed="true"]';

/** The active item's box inside the bar, relative to the padding box where an absolute child's 0,0 is. */
function measureIn(list: HTMLElement): Box | null {
  const item = list.querySelector<HTMLElement>(ACTIVE);
  if (!item) return null;
  const outer = list.getBoundingClientRect();
  const inner = item.getBoundingClientRect();
  return { x: inner.left - outer.left - list.clientLeft, y: inner.top - outer.top - list.clientTop, w: inner.width, h: inner.height };
}

/**
 * Put it inside the bar, as its first child: it measures the bar through its own
 * parent. (A ref on the bar isn't set yet when a child's layout effect runs on
 * mount, so the bar's ref can't be passed in.)
 */
interface SegmentedIndicatorProps {
  /** Changes when the active item does, such as the path or the tab value. */
  active: unknown;
  /** Remember the spot across pages under this key. */
  memoryKey?: string;
  /** "li" inside a list. */
  as?: "span" | "li";
}

export function SegmentedIndicator({ active, memoryKey, as: Tag = "span" }: SegmentedIndicatorProps) {
  const self = useRef<HTMLElement>(null);
  const [box, setBox] = useState<Box | null>(() => (memoryKey ? memory.get(memoryKey) ?? null : null));
  const [animate, setAnimate] = useState(false);

  useLayoutEffect(() => {
    const list = self.current?.parentElement;
    if (!list) return;
    const measure = () => {
      const next = measureIn(list);
      setBox(next);
      if (memoryKey && next) memory.set(memoryKey, next);
    };

    if (animate) {
      measure();
      return;
    }
    // First paint: from the remembered spot (if any), then slide to the real one.
    if (!box) measure();
    const frame = requestAnimationFrame(() => {
      setAnimate(true);
      measure();
    });
    return () => cancelAnimationFrame(frame);
    // Runs when the active item changes; box and animate are read, not watched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, memoryKey]);

  // Labels can wrap differently after a resize or a language change.
  useLayoutEffect(() => {
    const list = self.current?.parentElement;
    if (!list || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const next = measureIn(list);
      if (!next) return;
      setBox(next);
      if (memoryKey) memory.set(memoryKey, next);
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [memoryKey]);

  return (
    <Tag
      // One ref type for either tag; both are plain HTML elements.
      ref={self as RefObject<HTMLLIElement & HTMLSpanElement>}
      aria-hidden
      role={Tag === "li" ? "presentation" : undefined}
      className={cn(
        "pointer-events-none absolute left-0 top-0 z-0 rounded-md bg-card shadow-soft",
        animate && "transition-[transform,width,height,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
      )}
      style={{
        transform: `translate3d(${box?.x ?? 0}px, ${box?.y ?? 0}px, 0)`,
        width: box?.w ?? 0,
        height: box?.h ?? 0,
        opacity: box ? 1 : 0,
      }}
    />
  );
}

// Dialogs grow from where they were opened (#174). The last pointer press is
// remembered; a dialog that opens soon after it sets its transform-origin to
// that point, measured from its own box, so it scales out of the button that
// opened it. Opened from the keyboard, or long after the press, it grows from
// its centre as before.
import { useCallback, type ForwardedRef } from "react";

const FRESH_MS = 1000;

let lastPress: { x: number; y: number; at: number } | null = null;

if (typeof document !== "undefined") {
  document.addEventListener(
    "pointerdown",
    (event) => {
      lastPress = { x: event.clientX, y: event.clientY, at: performance.now() };
    },
    { capture: true, passive: true },
  );
  // A key pressed after the click means the keyboard opened what comes next.
  document.addEventListener("keydown", () => {
    lastPress = null;
  }, { capture: true });
}

/** The transform-origin that makes `el` grow from the last press, or null to keep its centre. */
export function originFromPress(el: HTMLElement, now = performance.now()): string | null {
  if (!lastPress || now - lastPress.at > FRESH_MS) return null;
  const rect = el.getBoundingClientRect();
  // On mount the box is scaled about its centre, so its centre is where it settles.
  const left = rect.left + rect.width / 2 - el.offsetWidth / 2;
  const top = rect.top + rect.height / 2 - el.offsetHeight / 2;
  return `${Math.round(lastPress.x - left)}px ${Math.round(lastPress.y - top)}px`;
}

// Measured once per opening: later renders happen mid-animation, when the box
// is no longer centred on where it settles.
const placed = new WeakSet<HTMLElement>();

/** A ref for dialog content that grows it from the last press, passing the element on to `forwarded`. */
export function useGrowFromPress<T extends HTMLElement>(forwarded: ForwardedRef<T>) {
  return useCallback(
    (el: T | null) => {
      if (el && !placed.has(el)) {
        placed.add(el);
        const origin = originFromPress(el);
        if (origin) el.style.transformOrigin = origin;
      }
      if (typeof forwarded === "function") forwarded(el);
      else if (forwarded) forwarded.current = el;
    },
    [forwarded],
  );
}

/** For tests: forget the last press. */
export function resetLastPress() {
  lastPress = null;
}

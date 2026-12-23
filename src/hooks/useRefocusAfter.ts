import { useEffect, useRef } from "react";

/**
 * Puts focus back in a text box when `busy` goes from true to false (#192).
 * A chat box is disabled while a reply streams in, and a disabled box loses
 * focus, so without this the member had to click it again before typing.
 * It does nothing on mount, so opening a chat doesn't pop up a phone keyboard.
 */
export function useRefocusAfter<T extends HTMLElement = HTMLTextAreaElement>(busy: boolean) {
  const ref = useRef<T>(null);
  const wasBusy = useRef(busy);

  useEffect(() => {
    const finished = wasBusy.current && !busy;
    wasBusy.current = busy;
    if (!finished) return;
    // After the render that re-enables the box.
    // Only if nothing else took focus meanwhile (a menu, a link): a disabled
    // box drops focus to <body>, and that's the case to undo.
    const timer = setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active !== ref.current) return;
      ref.current?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [busy]);

  return ref;
}

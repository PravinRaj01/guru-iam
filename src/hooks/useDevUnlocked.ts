import { useEffect, useState } from "react";

const KEY = "devToolsUnlocked";

/**
 * Whether the developer view (AI insights) is unlocked on this device. Settings
 * fires a `storage` event when it changes, so every reader updates at once.
 */
export function useDevUnlocked(): boolean {
  const [unlocked, setUnlocked] = useState(() => localStorage.getItem(KEY) === "true");
  useEffect(() => {
    const read = () => setUnlocked(localStorage.getItem(KEY) === "true");
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, []);
  return unlocked;
}

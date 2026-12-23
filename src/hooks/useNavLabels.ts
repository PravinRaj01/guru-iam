import { useCallback, useEffect, useState } from "react";

const KEY = "guru_nav_labels";

/**
 * Whether the phone bottom bar shows a name under each icon (#195). Off by
 * default; members who find icons alone hard to read turn it on in
 * Settings → Appearance. Kept on this device, like light or dark mode.
 */
export function useNavLabels(): [boolean, (show: boolean) => void] {
  const [show, setShow] = useState(() => localStorage.getItem(KEY) === "true");

  useEffect(() => {
    const read = () => setShow(localStorage.getItem(KEY) === "true");
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, []);

  const set = useCallback((next: boolean) => {
    if (next) localStorage.setItem(KEY, "true");
    else localStorage.removeItem(KEY);
    // A storage event only reaches other tabs; tell this one's readers too.
    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
  }, []);

  return [show, set];
}

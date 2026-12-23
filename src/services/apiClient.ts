// The web app's API client: the shared client (@guru/shared/api/client) set up
// for a browser. The session lives in localStorage so every tab shares it,
// navigator.locks keeps token renewal to one tab at a time, and the storage
// event tells this tab when another one signs in or out.
//
// Importing this module configures the client; main.tsx imports it first.
import { configureApi } from "@guru/shared/api/client";

export const API_BASE_URL: string =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
  (import.meta.env.DEV ? "http://localhost:8000/api/v1" : "");

if (!API_BASE_URL) {
  console.error("VITE_API_BASE_URL is not set: API requests will fail.");
}

configureApi({
  baseUrl: API_BASE_URL,
  storage: {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
    removeItem: (key) => localStorage.removeItem(key),
  },
  lock: (name, fn) =>
    typeof navigator !== "undefined" && navigator.locks ? navigator.locks.request(name, fn) : fn(),
  // The storage event fires in every tab except the one that wrote the change.
  watchStorage: (onChange) => {
    const listener = (event: StorageEvent) => onChange(event.key, event.oldValue);
    window.addEventListener("storage", listener);
    return () => window.removeEventListener("storage", listener);
  },
});

export * from "@guru/shared/api/client";

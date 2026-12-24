// Where a notification opens (MOBILE_PLAN.md §6 B5). Every push and every row
// in the notification list carries the website path it opens there
// ("/check-in", "/achievements", "/ai-agent?conversation=…"); the app opens
// its own screen for that path, or the section that will hold it.
import type { Href } from "expo-router";

import { SECTIONS } from "@/lib/sections";

const OWN: Record<string, Href> = {
  "/settings": "/settings",
  "/notifications": "/notifications",
};

const TAB: Record<(typeof SECTIONS)[number]["route"], Href> = {
  index: "/",
  recovery: "/recovery",
  progress: "/progress",
  coach: "/coach",
  community: "/community",
};

/** The app route for a website path; Today for anything unknown. */
export function appRoute(url: unknown): Href {
  if (typeof url !== "string" || !url.startsWith("/")) return "/";
  const path = url.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (OWN[path]) return OWN[path];
  // A coach check-in opens its own conversation.
  if (path === "/ai-agent") {
    // Read by hand: React Native's URLSearchParams is only partly there.
    const match = /[?&]conversation=([^&#]+)/.exec(url);
    const conversation = match ? decodeURIComponent(match[1]) : null;
    if (conversation) return { pathname: "/coach", params: { conversation } };
  }
  for (const section of SECTIONS) {
    const page = section.pages.find((p) => p.webPath === path);
    if (page) return page.route ?? TAB[section.route];
  }
  return "/";
}

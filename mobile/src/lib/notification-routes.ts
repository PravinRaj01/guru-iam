// Where a notification opens (MOBILE_PLAN.md §6 B5). Every push and every row
// in the notification list carries the website path it opens there
// ("/check-in", "/achievements", "/ai-agent?conversation=…"); the app opens
// its own screen for that path, or the section that will hold it.
import type { Href } from "expo-router";

import { SECTIONS } from "@/lib/sections";
import { sectionForHash } from "@/screens/settings/sections";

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

/** A query value, read by hand: React Native's URLSearchParams is only partly there. */
function param(url: string, name: string): string | null {
  const match = new RegExp(`[?&]${name}=([^&#]+)`).exec(url);
  return match ? decodeURIComponent(match[1]) : null;
}

/** The app route for a website path; Today for anything unknown. */
export function appRoute(url: unknown): Href {
  if (typeof url !== "string" || !url.startsWith("/")) return "/";
  const path = url.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  // A settings link names its section in the hash ("/settings#reminders").
  if (path === "/settings") {
    const section = sectionForHash(url.split("#")[1] ?? "");
    if (section) return { pathname: "/settings/[section]", params: { section } };
  }
  if (OWN[path]) return OWN[path];
  // A comment or love on your post opens its comments (#292).
  if (path === "/community") {
    const post = param(url, "post");
    if (post)
      return { pathname: "/post/[id]", params: { id: post, anonymous: param(url, "anonymous") === "1" ? "1" : "0" } };
  }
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

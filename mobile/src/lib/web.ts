// Pages the app doesn't have yet open on the website, in an in-app browser.
import * as WebBrowser from "expo-web-browser";

import { WEB_URL } from "@/lib/api";

export function openOnWeb(path: string) {
  return WebBrowser.openBrowserAsync(new URL(path, WEB_URL).toString());
}

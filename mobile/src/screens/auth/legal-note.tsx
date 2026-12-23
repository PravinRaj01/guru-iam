// "By continuing you agree to the Terms of use and Privacy policy." The legal
// pages open from the website, the one place their text lives (MOBILE_PLAN.md §7).
import * as WebBrowser from "expo-web-browser";
import { StyleSheet } from "react-native";

import { AppText } from "@/components/app-text";
import { WEB_URL } from "@/lib/api";
import { useLanguage } from "@/providers/language-provider";

const open = (path: string) => WebBrowser.openBrowserAsync(new URL(path, WEB_URL).toString());

export function LegalNote() {
  const { t } = useLanguage();
  return (
    <AppText variant="caption" tone="muted" style={styles.note}>
      {`${t("auth.agreePrefix")} `}
      <AppText variant="caption" tone="primary" accessibilityRole="link" onPress={() => open("/terms")}>
        {t("auth.terms")}
      </AppText>
      {` ${t("auth.and")} `}
      <AppText variant="caption" tone="primary" accessibilityRole="link" onPress={() => open("/privacy")}>
        {t("auth.privacy")}
      </AppText>
      .
    </AppText>
  );
}

const styles = StyleSheet.create({
  note: { textAlign: "center" },
});

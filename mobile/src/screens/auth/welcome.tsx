// The first screen of a fresh install (MOBILE_PLAN.md §7): the logo and
// wordmark large, the tagline, what Guru does in three points, then the two
// ways in. The web's long landing story is the store listing's job.
import { Image } from "expo-image";
import { router } from "expo-router";
import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { StyleSheet, View } from "react-native";

import type { TranslationKey } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing, type Palette } from "@/theme";

import { FormFrame } from "@/components/form-frame";
import { LegalNote } from "./legal-note";

const POINTS: { text: TranslationKey; sf: SFSymbol; md: AndroidSymbol; tone: keyof Palette }[] = [
  { text: "auth.point.track", sf: "calendar.badge.checkmark", md: "event_available", tone: "success" },
  { text: "auth.point.coach", sf: "bubble.left.and.text.bubble.right", md: "forum", tone: "brand" },
  { text: "auth.point.community", sf: "person.3", md: "group", tone: "chart-2" },
];

export function Welcome() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  return (
    <FormFrame centered>
      <View style={styles.hero}>
        <Image
          source={require("@/assets/images/logo.webp")}
          style={styles.logo}
          contentFit="contain"
          accessibilityIgnoresInvertColors
        />
        <AppText variant="display" display tone="primary" accessibilityRole="header">
          guru.
        </AppText>
        <AppText variant="heading" tone="muted" style={styles.center}>
          {t("auth.tagline")}
        </AppText>
      </View>

      <Card>
        {POINTS.map((point) => (
          <View key={point.text} style={styles.point}>
            <View style={[styles.badge, { backgroundColor: `${colors[point.tone]}26` }]}>
              <SymbolView name={{ ios: point.sf, android: point.md, web: point.md }} size={20} tintColor={colors[point.tone]} />
            </View>
            <AppText style={styles.pointText}>{t(point.text)}</AppText>
          </View>
        ))}
      </Card>

      <View style={styles.actions}>
        <Button label={t("auth.signUpTitle")} onPress={() => router.push("/sign-up")} />
        <Button label={t("auth.toSignIn")} variant="outline" onPress={() => router.push("/sign-in")} />
      </View>
      <LegalNote />
    </FormFrame>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  logo: { width: 88, height: 88 },
  center: { textAlign: "center" },
  point: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.xs },
  badge: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  pointText: { flex: 1 },
  actions: { gap: spacing.md },
});

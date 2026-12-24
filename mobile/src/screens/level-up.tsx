// The level-up moment (MOBILE_PLAN.md §7): full screen, the new level growing
// in with a firm haptic, then back to where the member was. With reduced
// motion it appears without movement or vibration.
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn, useReducedMotion, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { tapLevelUp } from "@/lib/haptics";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

const levelOf = (value: unknown) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export function LevelUp() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const params = useLocalSearchParams<{ from?: string; to?: string }>();
  const to = levelOf(params.to);
  const from = levelOf(params.from) ?? (to ? to - 1 : null);

  useEffect(() => {
    tapLevelUp();
  }, []);

  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));
  const levelText = (level: number) => fill(t("achievements.levelValue"), { level });

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top + spacing.xl,
          paddingBottom: insets.bottom + spacing.xl,
        },
      ]}
    >
      <View style={styles.middle}>
        <Animated.View entering={reduceMotion ? undefined : ZoomIn.springify().damping(12)}>
          <Image
            source={require("../../assets/images/level-up.webp")}
            style={styles.picture}
            contentFit="contain"
            accessible={false}
          />
        </Animated.View>
        <AppText variant="title" weight="700" tone="primary" accessibilityRole="header" style={styles.center}>
          {`✨ ${t("levelUp.title")} ✨`}
        </AppText>
        <AppText variant="heading" tone="muted" style={styles.center}>
          {t("levelUp.body")}
        </AppText>
        {to ? (
          <View
            accessible
            accessibilityLabel={fill(t("levelUp.announce"), { level: to })}
            accessibilityLiveRegion="polite"
            style={styles.levels}
          >
            {from ? (
              <AppText variant="title" weight="700" tone="muted">
                {levelText(from)}
              </AppText>
            ) : null}
            <AppText variant="title" tone="primary">
              →
            </AppText>
            <Animated.View entering={reduceMotion ? undefined : FadeIn.delay(250).duration(400)}>
              <AppText display style={[styles.newLevel, { color: colors["warning-strong"] }]}>
                {levelText(to)}
              </AppText>
            </Animated.View>
          </View>
        ) : null}
        <AppText tone="muted" style={styles.center}>
          {t("levelUp.keepGoing")}
        </AppText>
      </View>
      <Button label={t("levelUp.continue")} onPress={close} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: spacing.xl, justifyContent: "space-between" },
  middle: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md },
  picture: { width: 200, height: 160 },
  center: { textAlign: "center" },
  levels: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", justifyContent: "center", gap: spacing.md },
  newLevel: { fontSize: 40, lineHeight: 48 },
});

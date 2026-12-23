// Box breathing, as on the web: in, hold, out, hold, each for the same count.
// A dot travels round the square once a breath (Reanimated, on the UI thread);
// with reduced motion it stays still and the words lead. The screen stays on
// while it runs, and a finished session (not a stopped one) is recorded.
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { IconButton } from "@/components/icon-button";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

import { DoneToday } from "./done-today";
import { KeepAwake } from "./keep-awake";
import { useCopingToday } from "./use-coping-today";

const MINUTES = [1, 5, 10, 15];
const PHASES = ["coping.inhale", "coping.hold", "coping.exhale", "coping.hold"] as const;
const SIDE = 200;
const DOT = 24;

const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

export function Breathing() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const coping = useCopingToday();
  const reduceMotion = useReducedMotion();
  const [seconds, setSeconds] = useState(4);
  const [minutes, setMinutes] = useState(5);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const startedAt = useRef(0);
  const progress = useSharedValue(0);

  const phaseMs = seconds * 1000;
  const cycleMs = phaseMs * 4;
  const totalCycles = Math.max(1, Math.floor((minutes * 60) / (seconds * 4)));
  const phase = Math.floor(elapsed / phaseMs) % 4;
  const cycle = Math.min(Math.floor(elapsed / cycleMs) + 1, totalCycles);
  const phaseColors = [colors.primary, colors["chart-5"], colors.success, colors.warning];
  const color = phaseColors[phase];

  const stop = () => {
    cancelAnimation(progress);
    progress.value = 0;
    setRunning(false);
    setElapsed(0);
  };

  const start = () => {
    startedAt.current = Date.now();
    setElapsed(0);
    setRunning(true);
    progress.value = 0;
    if (!reduceMotion)
      progress.value = withRepeat(withTiming(4, { duration: cycleMs, easing: Easing.linear }), totalCycles, false);
  };

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      const now = Date.now() - startedAt.current;
      if (now >= totalCycles * cycleMs) {
        clearInterval(timer);
        stop();
        coping.markDone("breathing"); // finished, not stopped early
      } else setElapsed(now);
    }, 250);
    return () => clearInterval(timer);
  });

  const dot = useAnimatedStyle(() => {
    const side = Math.floor(progress.value) % 4;
    const f = progress.value - Math.floor(progress.value);
    const x = side === 0 ? f : side === 1 ? 1 : side === 2 ? 1 - f : 0;
    const y = side === 0 ? 0 : side === 1 ? f : side === 2 ? 1 : 1 - f;
    // Along the middle of the 4 pt border, which sits outside the inner box.
    const track = SIDE - 4;
    return { transform: [{ translateX: x * track - 2 - DOT / 2 }, { translateY: y * track - 2 - DOT / 2 }] };
  });

  return (
    <Card title={t("coping.boxBreathing")} hint={t("coping.breatheHint")}>
      {coping.doneToday("breathing") ? <DoneToday /> : null}
      {running ? (
        <View style={styles.session}>
          <KeepAwake tag="breathing" />
          <View style={styles.stage}>
            <View style={[styles.square, { borderColor: color }]}>
              <Animated.View style={[styles.dot, { backgroundColor: color }, dot]} />
            </View>
            <View style={styles.words} accessibilityLiveRegion="polite">
              <AppText variant="title" weight="700" style={{ color }}>
                {t(PHASES[phase])}
              </AppText>
              <AppText tone="muted">{`${t("coping.cycle")} ${cycle}/${totalCycles}`}</AppText>
            </View>
          </View>
          <View style={styles.row}>
            <View style={styles.flex}>
              <AppText variant="caption" tone="muted">
                {t("coping.elapsedTime")}
              </AppText>
              <AppText variant="heading" weight="700">
                {clock(elapsed)}
              </AppText>
            </View>
            <Button variant="outline" label={t("coping.stop")} onPress={stop} />
          </View>
          <AppText variant="caption" tone="muted">
            {t("mobile.coping.awake")}
          </AppText>
        </View>
      ) : (
        <View style={styles.settings}>
          <AppText weight="500">{t("coping.breathingLevel")}</AppText>
          <View style={styles.row}>
            <IconButton
              icon={{ ios: "minus", android: "remove", web: "remove" }}
              label={t("coping.shorter")}
              disabled={seconds <= 3}
              onPress={() => setSeconds(Math.max(3, seconds - 1))}
            />
            <AppText variant="title" weight="700" style={styles.count} accessibilityLiveRegion="polite">
              {`${seconds}s`}
            </AppText>
            <IconButton
              icon={{ ios: "plus", android: "add", web: "add" }}
              label={t("coping.longer")}
              disabled={seconds >= 8}
              onPress={() => setSeconds(Math.min(8, seconds + 1))}
            />
          </View>
          <AppText weight="500">{t("coping.sessionDuration")}</AppText>
          <View accessibilityRole="radiogroup" accessibilityLabel={t("coping.sessionDuration")} style={styles.chips}>
            {MINUTES.map((value) => {
              const selected = value === minutes;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setMinutes(value)}
                  style={[
                    styles.chip,
                    { borderColor: selected ? colors.primary : colors.border },
                    selected && { backgroundColor: colors.primary },
                  ]}
                >
                  <AppText weight="600" style={{ color: selected ? colors["primary-foreground"] : colors.foreground }}>
                    {fill(t("coping.takes"), { minutes: value })}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
          <Button label={fill(t("coping.startFor"), { minutes })} onPress={start} />
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  settings: { gap: spacing.md },
  session: { gap: spacing.lg },
  stage: { alignItems: "center", justifyContent: "center", paddingVertical: spacing.lg },
  square: { width: SIDE, height: SIDE, borderWidth: 4, borderRadius: radius.lg },
  dot: { position: "absolute", left: 0, top: 0, width: DOT, height: DOT, borderRadius: DOT / 2 },
  words: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: spacing.xs },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  flex: { flex: 1 },
  count: { flex: 1, textAlign: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    minHeight: MIN_TOUCH,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
  },
});

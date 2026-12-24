// Guided meditations, as on the web: the server writes the script (from the
// English title and description, #181) and the phone reads it aloud with its
// own voice (expo-speech). Android can't pause speech, so a meditation plays
// or stops. The screen stays on while it plays; one heard to the end is
// recorded.
import * as Speech from "expo-speech";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";

import { generateMeditation } from "@guru/shared/api/aiService";
import { fill, type TranslationKey } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ProgressBar } from "@/components/progress-bar";
import { dialog } from "@/components/dialog";
import { problemText } from "@/lib/problem";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing } from "@/theme";

import { DoneToday } from "./done-today";
import { KeepAwake } from "./keep-awake";
import { useCopingToday } from "./use-coping-today";

interface Meditation {
  id: string;
  /** English, as the script is written from it; the card shows the keys. */
  title: string;
  description: string;
  duration: number;
  titleKey: TranslationKey;
  descKey: TranslationKey;
  categoryKey: TranslationKey;
}

/** The web's three (src/components/coping/GuidedMeditations.tsx), with the same ids. */
export const MEDITATIONS: Meditation[] = [
  {
    id: "1",
    title: "Mindful Urge Surfing",
    duration: 300,
    description: "Learn to observe and let go of cravings without acting on them.",
    titleKey: "coping.med.urge",
    descKey: "coping.med.urgeDesc",
    categoryKey: "coping.med.cravings",
  },
  {
    id: "2",
    title: "Body Scan Relaxation",
    duration: 600,
    description: "Release tension and find calm through progressive relaxation.",
    titleKey: "coping.med.body",
    descKey: "coping.med.bodyDesc",
    categoryKey: "coping.med.relaxation",
  },
  {
    id: "3",
    title: "Self-Compassion Practice",
    duration: 480,
    description: "Cultivate kindness towards yourself in moments of difficulty.",
    titleKey: "coping.med.compassion",
    descKey: "coping.med.compassionDesc",
    categoryKey: "coping.med.support",
  },
];

/** The words as written, without the stage directions. */
export const scriptText = (script: string) =>
  script
    .replace(/\*\*(.*?)\*\*/g, "")
    .replace(/\((.*?)\)/g, "")
    .replace(/\[pause\]/gi, "\n\n")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Paragraphs grouped into pieces the phone's speech engine accepts. */
export function speechChunks(text: string, max: number): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const paragraph of text.split(/\n\n+/)) {
    const pieces =
      paragraph.length > max ? (paragraph.match(new RegExp(`.{1,${max}}(\\s|$)`, "g")) ?? []) : [paragraph];
    for (const piece of pieces) {
      if (current && current.length + piece.length + 2 > max) {
        chunks.push(current);
        current = "";
      }
      current = current ? `${current}\n\n${piece}` : piece;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export function Meditations() {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const coping = useCopingToday();
  const [current, setCurrent] = useState<Meditation | null>(null);
  const [state, setState] = useState<"loading" | "playing" | null>(null);
  const [script, setScript] = useState("");
  const [showScript, setShowScript] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  // A newer play or a stop makes an older script's callbacks do nothing.
  const run = useRef(0);

  useEffect(() => {
    if (state !== "playing") return;
    const timer = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [state]);

  // Leaving the screen stops the voice.
  useEffect(
    () => () => {
      run.current += 1;
      void Speech.stop();
    },
    [],
  );

  const stop = () => {
    run.current += 1;
    void Speech.stop();
    setState(null);
    setCurrent(null);
    setShowScript(false);
    setElapsed(0);
  };

  const play = async (meditation: Meditation) => {
    stop();
    const mine = ++run.current;
    setCurrent(meditation);
    setState("loading");
    try {
      const data = await generateMeditation({
        title: meditation.title,
        description: meditation.description,
        duration: meditation.duration,
      });
      if (run.current !== mine) return;
      const text = scriptText(data.script);
      setScript(text);
      setState("playing");
      const chunks = speechChunks(text.replace(/\n\n/g, "... "), Math.min(Speech.maxSpeechInputLength || 4000, 3900));
      chunks.forEach((chunk, i) =>
        Speech.speak(chunk, {
          language: "en",
          rate: 0.9,
          onError: () => {
            if (run.current !== mine) return;
            stop();
            dialog.alert(t("coping.audioFailed"), t("mobile.coping.speechFailed"), undefined, { tone: "error" });
          },
          onDone:
            i === chunks.length - 1
              ? () => {
                  if (run.current !== mine) return;
                  stop();
                  coping.markDone("meditation", meditation.id); // heard to the end
                }
              : undefined,
        }),
      );
    } catch (error) {
      if (run.current !== mine) return;
      stop();
      dialog.alert(t("coping.meditationFailed"), problemText(error, t, "coping.tryAgain"), undefined, {
        tone: "error",
      });
    }
  };

  return (
    <Card title={t("coping.meditationsTitle")} hint={t("coping.meditationsHint")}>
      {language !== "en" ? (
        <AppText variant="caption" tone="muted">
          {t("coping.audioEnglish")}
        </AppText>
      ) : null}
      {state === "playing" ? <KeepAwake tag="meditation" /> : null}
      <View style={styles.list}>
        {MEDITATIONS.map((meditation) => {
          const active = current?.id === meditation.id;
          const name = t(meditation.titleKey);
          return (
            <View
              key={meditation.id}
              style={[
                styles.item,
                { borderColor: active ? colors.brand : colors.border },
                active && { backgroundColor: `${colors.brand}1a` },
              ]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t(active && state ? "coping.stop" : "coping.play")}: ${name}`}
                accessibilityHint={t(meditation.descKey)}
                accessibilityState={{ busy: active && state === "loading" }}
                disabled={active && state === "loading"}
                onPress={() => (active && state ? stop() : void play(meditation))}
                style={styles.head}
              >
                <View style={styles.flex}>
                  <AppText weight="600">{name}</AppText>
                  <AppText tone="muted">{t(meditation.descKey)}</AppText>
                  <View style={styles.meta}>
                    <AppText variant="caption" tone="brand" weight="600">
                      {t(meditation.categoryKey)}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {fill(t("coping.takes"), { minutes: Math.floor(meditation.duration / 60) })}
                    </AppText>
                  </View>
                  {coping.doneToday("meditation", meditation.id) ? <DoneToday /> : null}
                </View>
                <View style={[styles.play, { backgroundColor: active && state ? colors.brand : colors.muted }]}>
                  {active && state === "loading" ? (
                    <ActivityIndicator color={colors["primary-foreground"]} />
                  ) : (
                    <SymbolView
                      name={
                        active && state
                          ? { ios: "stop.fill", android: "stop", web: "stop" }
                          : { ios: "play.fill", android: "play_arrow", web: "play_arrow" }
                      }
                      size={22}
                      tintColor={active && state ? colors["primary-foreground"] : colors.foreground}
                    />
                  )}
                </View>
              </Pressable>
              {active && state === "loading" ? (
                <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
                  {t("common.loading")}
                </AppText>
              ) : null}
              {active && state === "playing" ? (
                <View style={styles.player}>
                  <ProgressBar
                    value={elapsed}
                    max={meditation.duration}
                    label={`${clock(elapsed)} / ${clock(meditation.duration)}`}
                    color={colors.brand}
                  />
                  <View style={styles.times}>
                    <AppText variant="caption" tone="muted">
                      {clock(elapsed)}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {clock(meditation.duration)}
                    </AppText>
                  </View>
                  <AppText variant="caption" tone="muted">
                    {t("mobile.coping.awake")}
                  </AppText>
                  <Button
                    variant="ghost"
                    label={t(showScript ? "mobile.coping.hideScript" : "coping.viewScript")}
                    onPress={() => setShowScript(!showScript)}
                  />
                  {showScript ? (
                    <View style={[styles.script, { backgroundColor: colors.muted }]}>
                      <AppText variant="caption" tone="muted">
                        {t("coping.scriptHint")}
                      </AppText>
                      <AppText>{script}</AppText>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  item: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  head: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  flex: { flex: 1, gap: spacing.xs },
  meta: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  player: { gap: spacing.sm },
  times: { flexDirection: "row", justifyContent: "space-between" },
  script: { borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
});

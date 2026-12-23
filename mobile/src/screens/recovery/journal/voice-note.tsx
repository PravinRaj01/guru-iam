// A voice note for the journal: record, then the words go to the server to be
// turned into text (POST /ai/transcribe, as the web's voice input) and are
// added to the entry for the member to check. Mono AAC at 64 kbit/s keeps
// four minutes well under the server's 4 MB limit; recording stops itself there.
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from "expo-audio";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { transcribeFile } from "@guru/shared/api/aiService";
import { fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { FormAlert } from "@/components/form-alert";
import { problemText } from "@/lib/problem";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

/** The longest note, as the server's message says ("under about 4 minutes"). */
export const MAX_RECORDING_MS = 4 * 60 * 1000;

const PRESET: RecordingOptions = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64000 };

const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

export function VoiceNote({ onText, disabled = false }: { onText: (text: string) => void; disabled?: boolean }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const recorder = useAudioRecorder(PRESET);
  const status = useAudioRecorderState(recorder, 500);
  const [phase, setPhase] = useState<"idle" | "recording" | "sending">("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const limit = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Leaving the screen ends the time limit; the recorder releases itself.
  useEffect(() => () => clearTimeout(limit.current ?? undefined), []);

  const start = async () => {
    setProblem(null);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setProblem(t("mobile.voice.denied"));
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setPhase("recording");
      limit.current = setTimeout(() => void finish(true), MAX_RECORDING_MS);
    } catch {
      setProblem(t("mobile.voice.failed"));
      setPhase("idle");
    }
  };

  const finish = async (send: boolean) => {
    clearTimeout(limit.current ?? undefined);
    limit.current = null;
    try {
      await recorder.stop();
    } finally {
      void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    }
    const uri = recorder.uri;
    if (!send || !uri) {
      setPhase("idle");
      return;
    }
    setPhase("sending");
    try {
      const { text } = await transcribeFile({ uri, name: "voice.m4a", type: "audio/mp4" });
      if (text.trim()) onText(text.trim());
      else setProblem(t("mobile.voice.empty"));
    } catch (error) {
      setProblem(problemText(error, t, "mobile.voice.failed"));
    } finally {
      setPhase("idle");
    }
  };

  const elapsed = Math.min(status.durationMillis ?? 0, MAX_RECORDING_MS);

  return (
    <View style={styles.box}>
      {phase === "recording" ? (
        <>
          <View style={styles.live} accessibilityLiveRegion="polite">
            <View style={[styles.dot, { backgroundColor: colors.destructive }]} />
            <AppText weight="600">
              {fill(t("mobile.voice.recording"), { time: clock(elapsed), max: clock(MAX_RECORDING_MS) })}
            </AppText>
          </View>
          <Button label={t("mobile.voice.stop")} onPress={() => void finish(true)} />
          <Button variant="ghost" label={t("mobile.voice.discard")} onPress={() => void finish(false)} />
        </>
      ) : (
        <Button
          variant="outline"
          label={t(phase === "sending" ? "mobile.voice.transcribing" : "mobile.voice.record")}
          loading={phase === "sending"}
          disabled={disabled}
          onPress={() => void start()}
          icon={
            phase === "sending" ? null : (
              <SymbolView name={{ ios: "mic.fill", android: "mic", web: "mic" }} size={18} tintColor={colors.brand} />
            )
          }
        />
      )}
      <AppText variant="caption" tone="muted">
        {t("mobile.voice.hint")}
      </AppText>
      {problem ? <FormAlert text={problem} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.sm },
  live: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 28 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});

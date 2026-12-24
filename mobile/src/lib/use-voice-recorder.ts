// Records a voice note and turns it into text on the server (POST
// /ai/transcribe, as the web's voice input), for the journal and the coach.
// Mono AAC at 64 kbit/s keeps four minutes well under the server's 4 MB
// limit; recording stops itself there. The recording isn't kept.
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from "expo-audio";
import { File } from "expo-file-system";
import { useEffect, useRef, useState } from "react";

import { transcribeFile } from "@guru/shared/api/aiService";

import { problemText } from "@/lib/problem";
import { useLanguage } from "@/providers/language-provider";

/** The longest note, as the server's message says ("under about 4 minutes"). */
export const MAX_RECORDING_MS = 4 * 60 * 1000;

const PRESET: RecordingOptions = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64000 };

export const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

export type VoicePhase = "idle" | "recording" | "sending";

export function useVoiceRecorder(onText: (text: string) => void) {
  const { t } = useLanguage();
  const recorder = useAudioRecorder(PRESET);
  const status = useAudioRecorderState(recorder, 500);
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const limit = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Leaving the screen ends the time limit; the recorder releases itself.
  useEffect(() => () => clearTimeout(limit.current ?? undefined), []);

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
      const recording = new File(uri);
      const { text } = await transcribeFile({ name: "voice.m4a", type: "audio/mp4", bytes: () => recording.bytes() });
      if (text.trim()) onText(text.trim());
      else setProblem(t("mobile.voice.empty"));
    } catch (error) {
      setProblem(problemText(error, t, "mobile.voice.failed"));
    } finally {
      setPhase("idle");
    }
  };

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

  return {
    phase,
    problem,
    /** How long the current recording has run, in ms. */
    elapsed: Math.min(status.durationMillis ?? 0, MAX_RECORDING_MS),
    start: () => void start(),
    /** Stops and sends the recording to be turned into text. */
    stop: () => void finish(true),
    /** Stops and throws the recording away. */
    discard: () => void finish(false),
  };
}

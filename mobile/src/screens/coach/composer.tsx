// The message box: type, or record a voice note that fills the box for the
// member to check before sending. It says where a recording goes, and the
// microphone is off when the member's own model can't transcribe.
import { ActivityIndicator, StyleSheet, TextInput, View } from "react-native";

import { fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { FormAlert } from "@/components/form-alert";
import { IconButton } from "@/components/icon-button";
import { clock, MAX_RECORDING_MS, useVoiceRecorder } from "@/lib/use-voice-recorder";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing, type } from "@/theme";

import { useVoiceDestination } from "./use-coach";

export function Composer({
  value,
  onChange,
  onSend,
  sending,
}: {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  sending: boolean;
}) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const destination = useVoiceDestination();
  const voice = useVoiceRecorder((text) => onChange(value.trim() ? `${value.trimEnd()} ${text}` : text));
  const recording = voice.phase === "recording";
  const canSend = !!value.trim() && !sending && voice.phase === "idle";

  return (
    <View style={[styles.frame, { borderColor: colors.border, backgroundColor: colors.card }]}>
      {voice.problem ? <FormAlert text={voice.problem} /> : null}
      {voice.phase !== "idle" && destination.notice ? (
        <AppText variant="caption" tone="muted">
          {t(destination.notice)}
        </AppText>
      ) : null}
      <View style={styles.row}>
        {recording ? (
          <View style={styles.live} accessibilityLiveRegion="polite">
            <View style={[styles.dot, { backgroundColor: colors.destructive }]} />
            <AppText weight="600" style={styles.flex}>
              {fill(t("mobile.voice.recording"), { time: clock(voice.elapsed), max: clock(MAX_RECORDING_MS) })}
            </AppText>
            <IconButton
              icon={{ ios: "trash", android: "delete", web: "delete" }}
              label={t("mobile.voice.discard")}
              onPress={voice.discard}
            />
            <IconButton
              icon={{ ios: "stop.circle.fill", android: "stop_circle", web: "stop_circle" }}
              label={t("chatbot.voiceStop")}
              color={colors.destructive}
              onPress={voice.stop}
            />
          </View>
        ) : (
          <>
            <TextInput
              accessibilityLabel={t("chatbot.inputLabel")}
              placeholder={voice.phase === "sending" ? t("mobile.voice.transcribing") : t("chatbot.placeholderCoach")}
              placeholderTextColor={colors["muted-foreground"]}
              value={value}
              onChangeText={onChange}
              editable={voice.phase === "idle"}
              multiline
              style={[
                styles.input,
                { color: colors.foreground, borderColor: colors.input, backgroundColor: colors.background },
              ]}
            />
            {voice.phase === "sending" ? (
              <View style={styles.spinner}>
                <ActivityIndicator color={colors.primary} />
              </View>
            ) : (
              <IconButton
                icon={{ ios: "mic.fill", android: "mic", web: "mic" }}
                label={t("chatbot.voiceStart")}
                color={colors.brand}
                disabled={destination.blocked || sending}
                onPress={voice.start}
              />
            )}
            <View style={[styles.send, { backgroundColor: canSend ? colors.primary : colors.muted }]}>
              <IconButton
                icon={{ ios: "arrow.up", android: "send", web: "send" }}
                label={t("chatbot.send")}
                color={canSend ? colors["primary-foreground"] : colors["muted-foreground"]}
                disabled={!canSend}
                onPress={onSend}
              />
            </View>
          </>
        )}
      </View>
      {destination.blocked && destination.notice ? (
        <AppText variant="caption" tone="muted">
          {t(destination.notice)}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { gap: spacing.sm, padding: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: "row", alignItems: "flex-end", gap: spacing.xs },
  input: {
    flex: 1,
    ...type.body,
    minHeight: MIN_TOUCH,
    maxHeight: 140,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm + 2,
    paddingBottom: spacing.sm + 2,
  },
  spinner: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: "center", justifyContent: "center" },
  send: { borderRadius: MIN_TOUCH / 2 },
  live: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: MIN_TOUCH },
  dot: { width: 10, height: 10, borderRadius: 5, marginLeft: spacing.sm },
  flex: { flex: 1 },
});

// A voice note for the journal: record, then the words are added to the
// entry for the member to check (src/lib/use-voice-recorder.ts).
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";

import { fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { FormAlert } from "@/components/form-alert";
import { clock, MAX_RECORDING_MS, useVoiceRecorder } from "@/lib/use-voice-recorder";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

export function VoiceNote({ onText, disabled = false }: { onText: (text: string) => void; disabled?: boolean }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const voice = useVoiceRecorder(onText);

  return (
    <View style={styles.box}>
      {voice.phase === "recording" ? (
        <>
          <View style={styles.live} accessibilityLiveRegion="polite">
            <View style={[styles.dot, { backgroundColor: colors.destructive }]} />
            <AppText weight="600">
              {fill(t("mobile.voice.recording"), { time: clock(voice.elapsed), max: clock(MAX_RECORDING_MS) })}
            </AppText>
          </View>
          <Button label={t("mobile.voice.stop")} onPress={voice.stop} />
          <Button variant="ghost" label={t("mobile.voice.discard")} onPress={voice.discard} />
        </>
      ) : (
        <Button
          variant="outline"
          label={t(voice.phase === "sending" ? "mobile.voice.transcribing" : "mobile.voice.record")}
          loading={voice.phase === "sending"}
          disabled={disabled}
          onPress={voice.start}
          icon={
            voice.phase === "sending" ? null : (
              <SymbolView name={{ ios: "mic.fill", android: "mic", web: "mic" }} size={18} tintColor={colors.brand} />
            )
          }
        />
      )}
      <AppText variant="caption" tone="muted">
        {t("mobile.voice.hint")}
      </AppText>
      {voice.problem ? <FormAlert text={voice.problem} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.sm },
  live: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 28 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});

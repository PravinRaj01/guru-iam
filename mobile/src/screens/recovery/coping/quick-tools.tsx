// Quick things to try when an urge hits, each with how long it takes. They
// happen away from the app, so the member says when one is done.
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { StyleSheet, View } from "react-native";

import { fill, type TranslationKey } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing, type Palette } from "@/theme";

import { DoneToday } from "./done-today";
import { useCopingToday } from "./use-coping-today";

/** The web's quick tools, with the same ids for the record. */
const TOOLS: {
  id: string;
  titleKey: TranslationKey;
  descKey: TranslationKey;
  minutes: number;
  icon: SymbolViewProps["name"];
  tint: keyof Palette;
}[] = [
  {
    id: "walk",
    titleKey: "coping.walk",
    descKey: "coping.walkDesc",
    minutes: 5,
    icon: { ios: "figure.walk", android: "directions_walk", web: "directions_walk" },
    tint: "success",
  },
  {
    id: "call",
    titleKey: "coping.call",
    descKey: "coping.callDesc",
    minutes: 10,
    icon: { ios: "phone.fill", android: "call", web: "call" },
    tint: "chart-3",
  },
  {
    id: "music",
    titleKey: "coping.music",
    descKey: "coping.musicDesc",
    minutes: 5,
    icon: { ios: "music.note", android: "music_note", web: "music_note" },
    tint: "chart-5",
  },
];

export function QuickTools() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const coping = useCopingToday();
  return (
    <Card title={t("coping.quickTitle")} hint={t("coping.quickHint")}>
      <View style={styles.list}>
        {TOOLS.map((tool) => (
          <View key={tool.id} style={[styles.item, { borderColor: colors.border }]}>
            <View style={[styles.icon, { backgroundColor: `${colors[tool.tint]}26` }]}>
              <SymbolView name={tool.icon} size={22} tintColor={colors[tool.tint]} />
            </View>
            <View style={styles.body}>
              <AppText weight="600">{t(tool.titleKey)}</AppText>
              <AppText tone="muted">{t(tool.descKey)}</AppText>
              <AppText variant="caption" tone="muted">
                {fill(t("coping.takes"), { minutes: tool.minutes })}
              </AppText>
              {coping.doneToday("strategy", tool.id) ? (
                <DoneToday />
              ) : (
                <Button
                  variant="outline"
                  label={t("coping.markDone")}
                  accessibilityHint={t(tool.titleKey)}
                  disabled={coping.recording}
                  onPress={() => coping.markDone("strategy", tool.id)}
                  style={styles.done}
                />
              )}
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  item: { flexDirection: "row", gap: spacing.md, borderWidth: 1, borderRadius: radius.md, padding: spacing.md },
  icon: { width: 40, height: 40, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, gap: spacing.xs },
  done: { alignSelf: "flex-start", marginTop: spacing.xs },
});

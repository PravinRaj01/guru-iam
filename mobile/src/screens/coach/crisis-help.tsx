// "Get help now" (the web's CrisisHelp): the emergency number and the crisis
// lines the coach itself gives, each a call link, and a directory for other
// countries. Opened from the coach's bar, where it's always visible.
import { SymbolView } from "expo-symbols";
import * as WebBrowser from "expo-web-browser";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fill } from "@guru/shared/i18n";
import { CRISIS_LINES, EMERGENCY_NUMBER, HELPLINE_DIRECTORY } from "@guru/shared/logic/crisis";

import { AppText } from "@/components/app-text";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

const call = (tel: string) => void Linking.openURL(`tel:${tel}`).catch(() => {});

export function CrisisHelp() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const phone = (tint: string) => (
    <SymbolView name={{ ios: "phone.fill", android: "call", web: "call" }} size={22} tintColor={tint} />
  );

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingBottom: bottom + spacing.xl }]}
    >
      <View style={styles.head}>
        <AppText variant="heading" weight="600" accessibilityRole="header">
          {t("crisis.title")}
        </AppText>
        <AppText tone="muted">{t("crisis.description")}</AppText>
      </View>

      <Pressable
        accessibilityRole="link"
        accessibilityLabel={fill(t("mobile.coach.call"), { name: t("crisis.emergency"), number: EMERGENCY_NUMBER })}
        onPress={() => call(EMERGENCY_NUMBER)}
        style={({ pressed }) => [
          styles.line,
          {
            borderColor: colors.destructive,
            backgroundColor: pressed ? `${colors.destructive}26` : `${colors.destructive}14`,
          },
        ]}
      >
        {phone(colors.destructive)}
        <AppText weight="600" style={[styles.flex, { color: colors.destructive }]}>
          {t("crisis.emergency")}
        </AppText>
        <AppText variant="heading" weight="700" style={{ color: colors.destructive }}>
          {EMERGENCY_NUMBER}
        </AppText>
      </Pressable>

      {CRISIS_LINES.map((line) => (
        <Pressable
          key={line.tel}
          accessibilityRole="link"
          accessibilityLabel={fill(t("mobile.coach.call"), { name: line.name, number: line.number })}
          accessibilityHint={t(line.hours)}
          onPress={() => call(line.tel)}
          style={({ pressed }) => [
            styles.line,
            { borderColor: colors.border, backgroundColor: pressed ? colors.muted : colors.card },
          ]}
        >
          {phone(colors.brand)}
          <View style={styles.flex}>
            <AppText weight="600">{line.name}</AppText>
            <AppText variant="caption" tone="muted">
              {t(line.hours)}
            </AppText>
          </View>
          <AppText weight="700">{line.number}</AppText>
        </Pressable>
      ))}

      <AppText tone="muted">
        {`${t("crisis.elsewhere")} `}
        <AppText
          accessibilityRole="link"
          tone="brand"
          weight="600"
          onPress={() => void WebBrowser.openBrowserAsync(HELPLINE_DIRECTORY)}
        >
          findahelpline.com
        </AppText>
      </AppText>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  head: { gap: spacing.xs },
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: MIN_TOUCH + 12,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.lg,
  },
  flex: { flex: 1 },
});

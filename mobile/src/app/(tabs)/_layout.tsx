// The bottom bar: the web's five sections as native tabs (Material 3
// navigation on Android, the system tab bar on iOS).
import { NativeTabs } from "expo-router/native-tabs";

import { SECTIONS } from "@/lib/sections";
import { useLevelUp } from "@/lib/use-level-up";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";

export default function TabsLayout() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  useLevelUp(); // a new level shows wherever its XP was earned
  return (
    <NativeTabs
      backgroundColor={colors.card}
      indicatorColor={colors.accent}
      iconColor={{ default: colors["muted-foreground"], selected: colors.primary }}
      labelStyle={{ default: { color: colors["muted-foreground"] }, selected: { color: colors.foreground } }}
      labelVisibilityMode="labeled"
    >
      {SECTIONS.map(({ route, labelKey, icon }) => (
        <NativeTabs.Trigger key={route} name={route} contentStyle={{ backgroundColor: colors.background }}>
          <NativeTabs.Trigger.Icon sf={icon.sf} md={icon.md} />
          <NativeTabs.Trigger.Label>{t(labelKey)}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}

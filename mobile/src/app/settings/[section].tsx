import { useLocalSearchParams } from "expo-router";

import { Settings } from "@/screens/settings";
import { SettingsSection } from "@/screens/settings/section";
import { isSettingsSection } from "@/screens/settings/sections";

export default function SettingsSectionRoute() {
  const { section } = useLocalSearchParams<{ section: string }>();
  // An unknown section (an old link) shows the list.
  return isSettingsSection(section) ? <SettingsSection id={section} /> : <Settings />;
}

// Android: the Material 3 slider (Jetpack Compose) in the app's colours.
// TalkBack reads and moves it like any system slider.
import { Host, Slider } from "@expo/ui/jetpack-compose";

import { useTheme } from "@/providers/theme-provider";

import type { LevelSliderProps } from "./level-slider";

export function LevelSlider({ value, onChange, min, max, disabled }: LevelSliderProps) {
  const { colors } = useTheme();
  return (
    <Host matchContents={{ vertical: true }} style={{ width: "100%" }}>
      <Slider
        value={value}
        min={min}
        max={max}
        // Compose counts the stops between the ends: 0–10 in whole steps has 9.
        steps={max - min - 1}
        enabled={!disabled}
        onValueChange={(next) => onChange(Math.round(next))}
        colors={{
          thumbColor: colors.primary,
          activeTrackColor: colors.primary,
          inactiveTrackColor: colors.muted,
          activeTickColor: colors["primary-foreground"],
          inactiveTickColor: colors["muted-foreground"],
        }}
      />
    </Host>
  );
}

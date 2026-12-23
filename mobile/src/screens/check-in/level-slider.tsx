// A whole-number slider, such as urges from 0 to 10. Android has its own file
// (level-slider.android.tsx) with the app's colours; elsewhere it's the
// universal @expo/ui slider.
import { Host, Slider } from "@expo/ui";

export interface LevelSliderProps {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  disabled?: boolean;
}

export function LevelSlider({ value, onChange, min, max, disabled }: LevelSliderProps) {
  return (
    <Host matchContents={{ vertical: true }} style={{ width: "100%" }}>
      <Slider value={value} min={min} max={max} step={1} disabled={disabled} onValueChange={(next) => onChange(Math.round(next))} />
    </Host>
  );
}

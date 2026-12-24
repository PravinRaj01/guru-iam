// A small tap to confirm a save (MOBILE_PLAN.md §8). It follows the system's
// reduce-motion setting, and a phone without a vibration motor just skips it.
import * as Haptics from "expo-haptics";
import { AccessibilityInfo } from "react-native";

let reduceMotion = false;
void AccessibilityInfo.isReduceMotionEnabled()
  .then((enabled) => {
    reduceMotion = enabled;
  })
  .catch(() => {});
AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
  reduceMotion = enabled;
});

/** A light tap, for a check-in saved. */
export function tapSaved(): void {
  if (reduceMotion) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** A firm tap and then the success pattern, for a new level. */
export function tapLevelUp(): void {
  if (reduceMotion) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
  setTimeout(() => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}), 180);
}

/** The system's success pattern, for a goal reached. */
export function tapSuccess(): void {
  if (reduceMotion) return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

// Keeps the screen on for as long as it's shown: rendered only while a
// breathing exercise or a meditation runs (MOBILE_PLAN.md §8).
import { useKeepAwake } from "expo-keep-awake";

export function KeepAwake({ tag }: { tag: string }) {
  useKeepAwake(tag);
  return null;
}

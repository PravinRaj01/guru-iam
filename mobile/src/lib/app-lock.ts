// The app lock (MOBILE_PLAN.md §8, M9): off by default, kept on this phone
// only. When on, Guru asks for the fingerprint, face or the phone's own PIN on
// open and after a set time away, and keeps its screen out of the app
// switcher (and, on Android, out of screenshots).
import * as LocalAuthentication from "expo-local-authentication";
import * as ScreenCapture from "expo-screen-capture";
import { Platform } from "react-native";

import { deviceStorage } from "@/lib/storage";

export const APP_LOCK_KEY = "app_lock";

/** Seconds away before Guru asks again. */
export const LOCK_AFTER = [0, 60, 300] as const;
export type LockAfter = (typeof LOCK_AFTER)[number];

export interface LockSetting {
  on: boolean;
  after: LockAfter;
}

/** Off, and a minute away once turned on: the share sheet or a quick call doesn't lock it. */
export const LOCK_OFF: LockSetting = { on: false, after: 60 };

export function readLockSetting(): LockSetting {
  try {
    const raw = deviceStorage.getItem(APP_LOCK_KEY);
    if (!raw) return LOCK_OFF;
    const saved = JSON.parse(raw) as Partial<LockSetting>;
    const after = LOCK_AFTER.find((a) => a === saved.after) ?? LOCK_OFF.after;
    return { on: saved.on === true, after };
  } catch {
    return LOCK_OFF;
  }
}

export function saveLockSetting(setting: LockSetting) {
  deviceStorage.setItem(APP_LOCK_KEY, JSON.stringify(setting));
}

/** Whether the phone has a screen lock (PIN, pattern, fingerprint or face) to check against. */
export async function phoneHasLock(): Promise<boolean> {
  try {
    return (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;
  } catch {
    return false;
  }
}

let inSheet = 0;
/**
 * True while Guru has opened one of the phone's own sheets: the PIN screen,
 * Health Connect's permissions. On Android each is its own activity, so the
 * app goes to the background meanwhile: that isn't leaving.
 */
export const inSystemSheet = () => inSheet > 0;

/** Runs `work`, which opens a system sheet, without that counting as leaving Guru. */
export async function withSystemSheet<T>(work: () => Promise<T>): Promise<T> {
  inSheet += 1;
  try {
    return await work();
  } finally {
    inSheet -= 1;
  }
}

/** Asks for the fingerprint, face or the phone's PIN. True once it's them. */
export async function confirmOwner(promptMessage: string, cancelLabel: string): Promise<boolean> {
  try {
    const result = await withSystemSheet(() =>
      LocalAuthentication.authenticateAsync({
        promptMessage,
        cancelLabel,
        disableDeviceFallback: false,
      }),
    );
    return result.success;
  } catch {
    return false;
  }
}

/** Keeps Guru's screen out of the app switcher (and Android's screenshots) while the lock is on. */
export async function hideScreen(hidden: boolean) {
  try {
    if (Platform.OS === "android") {
      await (hidden
        ? ScreenCapture.preventScreenCaptureAsync("app-lock")
        : ScreenCapture.allowScreenCaptureAsync("app-lock"));
    } else if (Platform.OS === "ios") {
      await (hidden
        ? ScreenCapture.enableAppSwitcherProtectionAsync()
        : ScreenCapture.disableAppSwitcherProtectionAsync());
    }
  } catch {
    // Not on this phone: the lock itself still works.
  }
}

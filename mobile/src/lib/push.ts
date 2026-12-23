// Push notifications on this phone (MOBILE_PLAN.md §8, #236): the Android
// channels, the permission, and this phone's Expo push token, which the API
// keeps so reminders reach the phone as well as the browser.
//
// The token is remembered on the phone, so signing out can remove it from the
// API before the session ends.
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { Linking, Platform } from "react-native";

import { registerPushDevice, removePushDevice } from "@guru/shared/api/pushService";
import type { TranslationKey } from "@guru/shared/i18n";

const TOKEN_KEY = "guru.push-token";
const ASKED_KEY = "guru.push-asked";

/** The API sends each kind of message to one of these (backend expo_push.CHANNELS). */
export const CHANNELS: { id: string; name: TranslationKey; description: TranslationKey; importance: AndroidImportance }[] = [
  { id: "reminders", name: "mobile.channel.reminders", description: "mobile.channel.remindersDesc", importance: AndroidImportance.HIGH },
  { id: "milestones", name: "mobile.channel.milestones", description: "mobile.channel.milestonesDesc", importance: AndroidImportance.DEFAULT },
  { id: "community", name: "mobile.channel.community", description: "mobile.channel.communityDesc", importance: AndroidImportance.DEFAULT },
  { id: "coach", name: "mobile.channel.coach", description: "mobile.channel.coachDesc", importance: AndroidImportance.HIGH },
];

// While the app is open a notification still shows, quietly.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/**
 * - granted: on
 * - undetermined: never asked (Android 13+ asks; older Android starts granted)
 * - denied: refused once; it can still be asked again
 * - blocked: only the phone's settings can turn it on now
 */
export type PushPermission = "granted" | "undetermined" | "denied" | "blocked";

function permissionOf(response: Notifications.NotificationPermissionsStatus): PushPermission {
  if (response.granted) return "granted";
  if (response.status === "undetermined") return "undetermined";
  return response.canAskAgain ? "denied" : "blocked";
}

/** Creates the channels, named in the member's language; names update when called again. */
export async function setUpChannels(t: (key: TranslationKey) => string): Promise<void> {
  if (Platform.OS !== "android") return;
  await Promise.all(
    CHANNELS.map((c) =>
      Notifications.setNotificationChannelAsync(c.id, {
        name: t(c.name),
        description: t(c.description),
        importance: c.importance,
        lightColor: "#157979",
      }),
    ),
  );
}

export async function getPermission(): Promise<PushPermission> {
  return permissionOf(await Notifications.getPermissionsAsync());
}

export async function askPermission(): Promise<PushPermission> {
  await AsyncStorage.setItem(ASKED_KEY, "1");
  return permissionOf(await Notifications.requestPermissionsAsync());
}

/** Whether Today's "turn on notifications" card was answered (yes or not now). */
export async function wasAsked(): Promise<boolean> {
  return (await AsyncStorage.getItem(ASKED_KEY)) === "1";
}

export async function markAsked(): Promise<void> {
  await AsyncStorage.setItem(ASKED_KEY, "1");
}

/**
 * Gets this phone's token and saves it with the API (again on every start, so
 * it stays fresh). Only once permission is granted; throws if the token or
 * the API can't be reached.
 */
export async function registerThisPhone(): Promise<string | null> {
  if ((await getPermission()) !== "granted") return null;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await registerPushDevice(token, Platform.OS === "ios" ? "ios" : "android");
  await AsyncStorage.setItem(TOKEN_KEY, token);
  return token;
}

/** Before signing out: the API stops sending to this phone. Never throws. */
export async function forgetThisPhone(): Promise<void> {
  const token = await AsyncStorage.getItem(TOKEN_KEY).catch(() => null);
  if (!token) return;
  try {
    await removePushDevice(token);
  } catch {
    // Offline: the next account to sign in here takes the token over.
  }
  await AsyncStorage.removeItem(TOKEN_KEY).catch(() => undefined);
}

/** The phone's settings for this app, where notifications and each channel are switched. */
export function openPhoneSettings(): Promise<void> {
  return Linking.openSettings();
}

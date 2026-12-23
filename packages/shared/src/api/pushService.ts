// A phone's push token (#236, MOBILE_PLAN.md §6 B1). The browser's web push
// subscription stays in the web app's usePushNotifications.
import { apiClient } from "./client";

export type PushPlatform = "android" | "ios";

/** Saves this phone's Expo push token, or refreshes it. */
export const registerPushDevice = (token: string, platform: PushPlatform): Promise<void> =>
  apiClient.post<void>("/push/devices", { token, platform });

/** Stops pushes to this phone; call it before signing out. */
export const removePushDevice = (token: string): Promise<void> =>
  apiClient.delete<void>(`/push/devices/${encodeURIComponent(token)}`);

/** A test notification to every browser and phone the member has. */
export const sendTestPush = (): Promise<{ success: boolean; message: string }> =>
  apiClient.post<{ success: boolean; message: string }>("/push/test", {});

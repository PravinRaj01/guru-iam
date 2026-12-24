// Push on this phone while someone is signed in (#236): the Android channels
// in their language, this phone's token saved with the API on every start,
// and a tapped notification opening its screen. Today and Settings read the
// permission from here and ask for it.
import { useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState } from "react-native";

import { appRoute } from "@/lib/notification-routes";
import { NOTIFICATIONS_KEY } from "@/lib/use-notifications";
import {
  askPermission,
  getPermission,
  markAsked,
  registerThisPhone,
  setUpChannels,
  wasAsked,
  type PushPermission,
} from "@/lib/push";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";

interface PushValue {
  /** null while it's being checked. */
  permission: PushPermission | null;
  /** Whether Today's card was answered, on this phone. */
  asked: boolean | null;
  /** Whether this phone's token is saved with the API, so pushes can reach it. null while checking. */
  connected: boolean | null;
  /** Asks (when the phone still can), then saves this phone's token. Throws if saving fails. */
  turnOn: () => Promise<PushPermission>;
  notNow: () => Promise<void>;
}

const PushContext = createContext<PushValue | null>(null);

export function PushProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const signedIn = status === "signedIn";
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const [asked, setAsked] = useState<boolean | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);

  // Channels first: Android drops a push for a channel the phone doesn't have.
  useEffect(() => {
    if (signedIn) void setUpChannels(t).catch(() => undefined);
  }, [signedIn, t]);

  // On sign-in, and whenever the app comes back (the member may have changed
  // the phone's settings): read the permission and refresh the token.
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    const check = async () => {
      const [now, answered] = await Promise.all([getPermission(), wasAsked()]);
      if (!active) return;
      setPermission(now);
      setAsked(answered);
      if (now !== "granted") {
        setConnected(false);
        return;
      }
      const saved = await registerThisPhone().then(
        () => true,
        () => false,
      );
      if (active) setConnected(saved);
    };
    void check().catch(() => undefined);
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void check().catch(() => undefined);
    });
    return () => {
      active = false;
      listener.remove();
    };
  }, [signedIn]);

  // A tap opens the matching screen, also when it started the app. While the
  // saved session is still being checked, or someone has to sign in first,
  // the tap waits and opens once they're in.
  useEffect(() => {
    if (!signedIn) return;
    const open = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      Notifications.clearLastNotificationResponse();
      router.push(appRoute(response.notification.request.content.data?.url));
    };
    open(Notifications.getLastNotificationResponse());
    const tapped = Notifications.addNotificationResponseReceivedListener(open);
    // One arriving while the app is open belongs in the list too.
    const arrived = Notifications.addNotificationReceivedListener(() => {
      void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
    });
    return () => {
      tapped.remove();
      arrived.remove();
    };
  }, [signedIn, queryClient]);

  const turnOn = useCallback(async () => {
    const current = await getPermission();
    const next = current === "granted" || current === "blocked" ? current : await askPermission();
    setPermission(next);
    setAsked(true);
    if (next !== "granted") {
      setConnected(false);
      return next;
    }
    try {
      await registerThisPhone();
    } catch (error) {
      setConnected(false);
      throw error;
    }
    setConnected(true);
    return next;
  }, []);

  const notNow = useCallback(async () => {
    await markAsked();
    setAsked(true);
  }, []);

  const value = useMemo(
    () => ({ permission, asked, connected, turnOn, notNow }),
    [permission, asked, connected, turnOn, notNow],
  );
  return <PushContext.Provider value={value}>{children}</PushContext.Provider>;
}

export function usePush(): PushValue {
  const value = useContext(PushContext);
  if (!value) throw new Error("usePush must be used inside <PushProvider>");
  return value;
}

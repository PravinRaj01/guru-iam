// Shows the lock screen over everything while the app lock is on (M9): on
// open, and on coming back after the chosen time away. Only for a signed-in
// member; the welcome screens hold nothing of theirs.
import { Image } from "expo-image";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, Modal, StyleSheet, View } from "react-native";

import { getStoredSession, onSessionChange } from "@guru/shared/api/client";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import {
  confirmOwner,
  hideScreen,
  isCheckingOwner,
  readLockSetting,
  saveLockSetting,
  type LockSetting,
} from "@/lib/app-lock";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

interface LockValue {
  setting: LockSetting;
  setSetting: (setting: LockSetting) => void;
}

const LockContext = createContext<LockValue | null>(null);

export function LockProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const [setting, setSettingState] = useState(readLockSetting);
  // Locked from the start when it's on and a member was signed in: opening
  // the app asks first. Signing in with a password doesn't ask again.
  const [locked, setLocked] = useState(() => readLockSetting().on && getStoredSession() !== null);
  const leftAt = useRef<number | null>(null);
  const active = status === "signedIn" && setting.on;

  // A session refused at launch, or a sign-out, ends the lock: signing in
  // again with a password doesn't ask a second time.
  useEffect(() => onSessionChange((next) => !next && setLocked(false)), []);

  useEffect(() => {
    void hideScreen(active);
  }, [active]);

  useEffect(() => {
    if (!setting.on) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background" && !isCheckingOwner()) leftAt.current = Date.now();
      if (state === "active" && leftAt.current !== null) {
        if (Date.now() - leftAt.current >= setting.after * 1000) setLocked(true);
        leftAt.current = null;
      }
    });
    return () => subscription.remove();
  }, [setting]);

  const setSetting = useCallback((next: LockSetting) => {
    saveLockSetting(next);
    setSettingState(next);
    if (!next.on) setLocked(false);
  }, []);

  const value = useMemo(() => ({ setting, setSetting }), [setting, setSetting]);
  return (
    <LockContext.Provider value={value}>
      {children}
      {active && locked ? <LockScreen onUnlocked={() => setLocked(false)} /> : null}
    </LockContext.Provider>
  );
}

export function useLock(): LockValue {
  const value = useContext(LockContext);
  if (!value) throw new Error("useLock must be used inside <LockProvider>");
  return value;
}

function LockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const [checking, setChecking] = useState(false);

  const unlock = useCallback(async () => {
    setChecking(true);
    const ok = await confirmOwner(t("mobile.lock.prompt"), t("common.cancel"));
    setChecking(false);
    if (ok) onUnlocked();
  }, [onUnlocked, t]);

  // Ask straight away; the button stays for after a cancel.
  useEffect(() => {
    const timer = setTimeout(() => void unlock(), 300);
    return () => clearTimeout(timer);
  }, [unlock]);

  return (
    // A Modal sits above the tabs and their sheets, and the Back button can't close it.
    <Modal visible animationType="none" statusBarTranslucent onRequestClose={() => undefined}>
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Image source={require("@/assets/images/logo.webp")} style={styles.logo} contentFit="contain" />
        <AppText variant="title" weight="700" accessibilityRole="header" style={styles.center}>
          {t("mobile.lock.locked")}
        </AppText>
        <AppText tone="muted" style={styles.center}>
          {t("mobile.lock.lockedHint")}
        </AppText>
        <Button
          label={t("mobile.lock.unlock")}
          loading={checking}
          onPress={() => void unlock()}
          style={styles.button}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: spacing.md },
  logo: { width: 72, height: 72 },
  center: { textAlign: "center" },
  button: { alignSelf: "stretch", marginTop: spacing.md },
});

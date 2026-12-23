// "Continue with Google" above the email form, then an "or" divider, as on the
// website. It opens Google's own account picker on the phone; a new Google
// account lands in onboarding like any other sign-up. Hidden in a build without
// the native module (see lib/google-sign-in).
import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import type { TranslationKey } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { FormAlert } from "@/components/form-alert";
import { googleProblem } from "@/lib/auth-errors";
import { googleSignInAvailable } from "@/lib/google-sign-in";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

export function GoogleSignIn({ mode }: { mode: "signIn" | "signUp" }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const { signInWithGoogle } = useAuth();
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<TranslationKey | null>(null);

  if (!googleSignInAvailable) return null;

  const start = async () => {
    setProblem(null);
    setLoading(true);
    try {
      // On success the gate moves on, and this screen goes with it.
      const signedIn = await signInWithGoogle();
      if (!signedIn) setLoading(false);
    } catch (error) {
      setProblem(googleProblem(error));
      setLoading(false);
    }
  };

  return (
    <View style={styles.region}>
      <Button
        variant="outline"
        label={t(mode === "signUp" ? "auth.googleSignUp" : "auth.googleContinue")}
        icon={<Image source={require("@/assets/images/google-mark.svg")} style={styles.mark} accessible={false} />}
        loading={loading}
        onPress={start}
      />
      {problem ? <FormAlert text={t(problem)} /> : null}
      <View style={styles.divider} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <View style={[styles.line, { backgroundColor: colors.border }]} />
        <AppText variant="caption" tone="muted" style={styles.or}>
          {t("auth.or")}
        </AppText>
        <View style={[styles.line, { backgroundColor: colors.border }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  region: { gap: spacing.lg },
  mark: { width: 20, height: 20 },
  divider: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  line: { flex: 1, height: StyleSheet.hairlineWidth },
  or: { textTransform: "uppercase", letterSpacing: 0.5 },
});

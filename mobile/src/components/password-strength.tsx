// "Strength: Strong" under a new password, in the web's words and colours.
import { STRENGTH, passwordStrength } from "@guru/shared/logic/passwordStrength";

import { AppText } from "@/components/app-text";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import type { Palette } from "@/theme";

const TONE: Record<keyof typeof STRENGTH, keyof Palette> = {
  weak: "destructive",
  medium: "warning-strong",
  strong: "success",
};

export function PasswordStrength({ password }: { password: string }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  if (!password) return null;
  const strength = passwordStrength(password);
  return (
    <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
      {`${t("auth.passwordStrengthLabel")} `}
      <AppText variant="caption" weight="600" style={{ color: colors[TONE[strength]] }}>
        {t(STRENGTH[strength].label)}
      </AppText>
    </AppText>
  );
}

// Text in the app's type scale (the web's text-display … text-caption) and
// colour tokens. Font scaling stays on, so the largest system size works.
import { Text, type TextProps } from "react-native";

import { useTheme } from "@/providers/theme-provider";
import { fonts, type, type Palette } from "@/theme";

type Variant = keyof typeof type;
type Tone = "default" | "muted" | "primary" | "brand";

const TONE: Record<Tone, keyof Palette> = {
  default: "foreground",
  muted: "muted-foreground",
  primary: "primary",
  brand: "brand",
};

export function AppText({
  variant = "body",
  tone = "default",
  weight,
  display = false,
  style,
  ...props
}: TextProps & { variant?: Variant; tone?: Tone; weight?: "400" | "500" | "600" | "700"; display?: boolean }) {
  const { colors } = useTheme();
  return (
    <Text
      {...props}
      style={[
        type[variant],
        { color: colors[TONE[tone]] },
        weight && { fontWeight: weight },
        display && { fontFamily: fonts.display },
        style,
      ]}
    />
  );
}

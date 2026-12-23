// A square button with just a symbol, 44 pt, for actions on a row (edit,
// delete). The label is read out, since there's no visible text.
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { Pressable, StyleSheet, type ColorValue } from "react-native";

import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius } from "@/theme";

export function IconButton({
  icon,
  label,
  onPress,
  color,
  disabled = false,
}: {
  icon: SymbolViewProps["name"];
  label: string;
  onPress: () => void;
  color?: ColorValue;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && { backgroundColor: colors.muted }, disabled && styles.off]}
    >
      <SymbolView name={icon} size={20} tintColor={color ?? colors["muted-foreground"]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  off: { opacity: 0.4 },
});

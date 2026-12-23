// A labelled text input with an optional hint and error under it. Passwords
// get a show/hide button. The label is the input's accessible name, and an
// error is announced when it appears.
import { SymbolView } from "expo-symbols";
import { useState, type ComponentRef, type Ref } from "react";
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from "react-native";

import { AppText } from "@/components/app-text";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing, type } from "@/theme";

/** What a ref to a TextField points at, for moving focus to the next field. */
export type TextInputHandle = ComponentRef<typeof TextInput>;

export function TextField({
  label,
  hint,
  error,
  password = false,
  accessory,
  ref,
  style,
  ...input
}: TextInputProps & {
  label: string;
  hint?: string;
  error?: string;
  /** Hides the text, with a button to show it. */
  password?: boolean;
  /** Shown at the end of the label row, such as "Forgot password?". */
  accessory?: React.ReactNode;
  ref?: Ref<TextInputHandle>;
}) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [shown, setShown] = useState(false);

  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <AppText weight="500">{label}</AppText>
        {accessory}
      </View>
      <View
        style={[
          styles.box,
          { borderColor: error ? colors.destructive : colors.input, backgroundColor: colors.background },
        ]}
      >
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error || hint}
          placeholderTextColor={colors["muted-foreground"]}
          secureTextEntry={password && !shown}
          autoCorrect={false}
          {...input}
          style={[styles.input, { color: colors.foreground }, style]}
        />
        {password ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(shown ? "auth.hidePassword" : "auth.showPassword")}
            onPress={() => setShown((value) => !value)}
            hitSlop={spacing.xs}
            style={styles.eye}
          >
            <SymbolView
              name={shown ? { ios: "eye.slash", android: "visibility_off", web: "visibility_off" } : { ios: "eye", android: "visibility", web: "visibility" }}
              size={20}
              tintColor={colors["muted-foreground"]}
            />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <AppText variant="caption" accessibilityLiveRegion="polite" style={{ color: colors.destructive }}>
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="caption" tone="muted">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xs + 2 },
  labelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  box: {
    minHeight: MIN_TOUCH + 4,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: radius.md,
    paddingLeft: spacing.md,
  },
  input: { flex: 1, ...type.body, paddingVertical: spacing.sm, paddingRight: spacing.md },
  eye: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: "center", justifyContent: "center" },
});

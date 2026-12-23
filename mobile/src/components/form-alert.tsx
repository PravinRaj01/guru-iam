// What the server said, inside the form rather than in a passing toast, and
// announced to screen readers when it appears. An optional action follows it
// (for example "Sign in instead").
import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { AppText } from "@/components/app-text";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing } from "@/theme";

export function FormAlert({ text, children }: { text: string; children?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.alert, { borderColor: colors.destructive, backgroundColor: `${colors.destructive}1a` }]}
    >
      <SymbolView
        name={{ ios: "exclamationmark.circle", android: "error", web: "error" }}
        size={18}
        tintColor={colors.destructive}
      />
      <View style={styles.body}>
        {/* The role sits on the message, not the box, so an action after it stays
            its own focusable link for screen readers. */}
        <AppText accessibilityRole="alert" accessibilityLiveRegion="assertive">
          {text}
        </AppText>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  alert: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  body: { flex: 1, gap: spacing.xs },
});

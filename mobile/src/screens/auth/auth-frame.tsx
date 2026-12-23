// The frame every signed-out screen shares: the page background, room for the
// keyboard (Android is edge-to-edge, so the window doesn't resize for it), and
// a scroll view so the largest font size still fits.
import { useHeaderHeight } from "expo-router/react-navigation";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

export function AuthFrame({ children, centered = false }: { children: ReactNode; centered?: boolean }) {
  const { colors } = useTheme();
  const headerHeight = useHeaderHeight();
  const { top, bottom } = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
      style={[styles.screen, { backgroundColor: colors.background }]}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          centered && styles.centered,
          { paddingTop: (headerHeight ? 0 : top) + spacing.lg, paddingBottom: bottom + spacing.xl },
        ]}
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, gap: spacing.lg, flexGrow: 1 },
  centered: { justifyContent: "center" },
});

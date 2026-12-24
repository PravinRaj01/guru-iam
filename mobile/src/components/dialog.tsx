// The app's pop-ups (#266), in place of the phone's plain system alert:
// - a dialog: a rounded card with an icon for its kind, the title, one line on
//   what happens, and the app's buttons (red for deleting);
// - an action sheet (`sheet: true`): rises from the bottom with rounded top
//   corners, a grabber, the heading, one row per option with its icon, and a
//   separate Cancel.
//
// `dialog.alert(title, message, buttons, options)` takes the same arguments as
// React Native's Alert.alert, so a screen swaps one for the other, and tests
// spy on it the same way. One <DialogHost /> near the root shows them.
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useEffect, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, SlideInDown, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing, type Palette } from "@/theme";

type Icon = SymbolViewProps["name"];

export interface DialogButton {
  text: string;
  /** cancel: closes it (also the back button and a tap outside); destructive: shown in red. */
  style?: "default" | "cancel" | "destructive";
  onPress?: () => unknown;
  /** Shown before the label in an action sheet. */
  icon?: Icon;
}

export interface DialogOptions {
  /** An action sheet from the bottom, for a menu of options. */
  sheet?: boolean;
  /** The icon at the top of a dialog. Defaults to "danger" when a button deletes. */
  tone?: "success" | "error" | "danger" | "block";
}

interface Shown {
  title: string;
  message?: string;
  buttons: DialogButton[];
  options: DialogOptions;
}

let show: ((dialog: Shown) => void) | null = null;

export const dialog = {
  alert(title: string, message?: string, buttons?: DialogButton[], options: DialogOptions = {}): void {
    // Without a host (it isn't mounted yet), the phone's own alert still tells them.
    if (!show) return Alert.alert(title, message, buttons);
    show({ title, message, buttons: buttons ?? [], options });
  },
};

export const OPTION_ICONS = {
  edit: { ios: "pencil", android: "edit", web: "edit" },
  delete: { ios: "trash", android: "delete", web: "delete" },
  check: { ios: "checkmark", android: "check", web: "check" },
  report: { ios: "flag", android: "flag", web: "flag" },
  block: { ios: "nosign", android: "block", web: "block" },
} satisfies Record<string, Icon>;

const TONES = {
  success: { icon: { ios: "checkmark.circle", android: "check_circle", web: "check_circle" }, color: "success" },
  error: { icon: { ios: "exclamationmark.circle", android: "error", web: "error" }, color: "destructive" },
  danger: { icon: OPTION_ICONS.delete, color: "destructive" },
  block: { icon: OPTION_ICONS.block, color: "destructive" },
} satisfies Record<NonNullable<DialogOptions["tone"]>, { icon: Icon; color: keyof Palette }>;

export function DialogHost() {
  const [current, setCurrent] = useState<Shown | null>(null);

  useEffect(() => {
    show = setCurrent;
    return () => {
      show = null;
    };
  }, []);

  if (!current) return null;
  const cancel = current.buttons.find((b) => b.style === "cancel");
  // Closes first, so a button that opens the next pop-up (Delete → "Delete this?") shows it.
  const press = (button?: DialogButton) => {
    setCurrent(null);
    void button?.onPress?.();
  };
  // Back and a tap outside: Cancel when there is one; a notice with only OK just closes.
  const dismissable = cancel !== undefined || current.buttons.length <= 1;
  const dismiss = () => {
    if (dismissable) press(cancel);
  };

  return (
    <Modal
      testID="dialog"
      transparent
      visible
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={dismiss}
    >
      {current.options.sheet ? (
        <ActionSheet shown={current} cancel={cancel} onPress={press} onDismiss={dismiss} />
      ) : (
        <DialogCard shown={current} onPress={press} onDismiss={dismiss} />
      )}
    </Modal>
  );
}

function Scrim({ onDismiss }: { onDismiss: () => void }) {
  const { t } = useLanguage();
  return (
    <Animated.View entering={FadeIn.duration(150)} style={[StyleSheet.absoluteFill, styles.scrim]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("common.close")}
        style={StyleSheet.absoluteFill}
        onPress={onDismiss}
      />
    </Animated.View>
  );
}

function DialogCard({
  shown,
  onPress,
  onDismiss,
}: {
  shown: Shown;
  onPress: (button?: DialogButton) => void;
  onDismiss: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { height } = useWindowDimensions();
  const deletes = shown.buttons.some((b) => b.style === "destructive");
  const toneName = shown.options.tone ?? (deletes ? "danger" : undefined);
  const tone = toneName ? TONES[toneName] : undefined;
  // The outcome buttons first, filled (red when it deletes); Cancel last, quiet.
  const actions = shown.buttons.filter((b) => b.style !== "cancel");
  const cancel = shown.buttons.find((b) => b.style === "cancel");
  const list = actions.length > 0 ? actions : cancel ? [] : [{ text: t("common.ok") }];

  return (
    <View style={styles.center}>
      <Scrim onDismiss={onDismiss} />
      <Animated.View
        entering={ZoomIn.duration(180)}
        accessibilityViewIsModal
        style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        {tone ? (
          <View style={[styles.toneIcon, { backgroundColor: `${colors[tone.color]}1f` }]}>
            <SymbolView name={tone.icon} size={26} tintColor={colors[tone.color]} />
          </View>
        ) : null}
        <AppText variant="heading" weight="700" accessibilityRole="header" style={styles.centered}>
          {shown.title}
        </AppText>
        {shown.message ? (
          // A long one (what Start over removes) scrolls, so the buttons stay on screen at any font size.
          <ScrollView style={{ maxHeight: height * 0.4 }} contentContainerStyle={styles.message}>
            <AppText tone="muted" style={styles.centered}>
              {shown.message}
            </AppText>
          </ScrollView>
        ) : null}
        <View style={styles.buttons}>
          {list.map((button, i) => (
            <Button
              key={`${i}-${button.text}`}
              label={button.text}
              variant={button.style === "destructive" ? "destructive" : i === 0 ? "primary" : "outline"}
              onPress={() => onPress(button)}
            />
          ))}
          {cancel ? <Button label={cancel.text} variant="ghost" onPress={() => onPress(cancel)} /> : null}
        </View>
      </Animated.View>
    </View>
  );
}

function ActionSheet({
  shown,
  cancel,
  onPress,
  onDismiss,
}: {
  shown: Shown;
  cancel?: DialogButton;
  onPress: (button?: DialogButton) => void;
  onDismiss: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { bottom } = useSafeAreaInsets();
  const options = shown.buttons.filter((b) => b.style !== "cancel");

  return (
    <View style={styles.bottom}>
      <Scrim onDismiss={onDismiss} />
      <Animated.View
        entering={SlideInDown.duration(220)}
        accessibilityViewIsModal
        style={[
          styles.sheet,
          { backgroundColor: colors.card, borderColor: colors.border, paddingBottom: bottom + spacing.lg },
        ]}
      >
        <View style={[styles.grabber, { backgroundColor: colors.border }]} />
        <View style={styles.sheetHead}>
          <AppText variant="heading" weight="700" accessibilityRole="header" numberOfLines={2}>
            {shown.title}
          </AppText>
          {shown.message ? <AppText tone="muted">{shown.message}</AppText> : null}
        </View>
        <View style={[styles.group, { backgroundColor: colors.background, borderColor: colors.border }]}>
          {options.map((option, i) => {
            const tint = option.style === "destructive" ? colors.destructive : colors.foreground;
            return (
              <Pressable
                key={`${i}-${option.text}`}
                accessibilityRole="button"
                accessibilityLabel={option.text}
                onPress={() => onPress(option)}
                style={({ pressed }) => [
                  styles.row,
                  i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                  pressed && { backgroundColor: colors.accent },
                ]}
              >
                {option.icon ? <SymbolView name={option.icon} size={22} tintColor={tint} /> : null}
                <AppText weight="600" style={{ color: tint }}>
                  {option.text}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        <Button label={cancel?.text ?? t("common.cancel")} variant="outline" onPress={() => onPress(cancel)} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: "rgba(0, 0, 0, 0.5)" },
  center: { flex: 1, justifyContent: "center", padding: spacing.xl },
  card: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 420,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.xl,
    gap: spacing.md,
    alignItems: "stretch",
  },
  toneIcon: {
    alignSelf: "center",
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  centered: { textAlign: "center" },
  message: { flexGrow: 0 },
  buttons: { gap: spacing.sm, marginTop: spacing.sm },
  bottom: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  grabber: { alignSelf: "center", width: 36, height: 4, borderRadius: 2, marginBottom: spacing.xs },
  sheetHead: { gap: spacing.xs, paddingHorizontal: spacing.xs },
  group: { borderRadius: radius.lg + 4, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  row: {
    minHeight: MIN_TOUCH + 8,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
});

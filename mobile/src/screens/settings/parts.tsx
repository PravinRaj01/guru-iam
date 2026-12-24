// The pieces every Settings section is built from, as on the web (#130): a
// switch with its label and one-line hint (and what opens under it), a native
// picker, a time, and the save row with a button named for what it saves.
import { Host, Picker } from "@expo/ui";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { useState, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Switch, View } from "react-native";

import { dateLocales } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { FormAlert } from "@/components/form-alert";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

export function SwitchRow({
  label,
  hint,
  value,
  onChange,
  disabled,
  children,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  /** Shown under the row while the switch is on, such as a time. */
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.switchBlock}>
      <View style={styles.switchRow}>
        <View style={styles.flex}>
          <AppText weight="600">{label}</AppText>
          {hint ? (
            <AppText variant="caption" tone="muted">
              {hint}
            </AppText>
          ) : null}
        </View>
        <Switch
          accessibilityLabel={label}
          accessibilityHint={hint}
          value={value}
          onValueChange={onChange}
          disabled={disabled}
          trackColor={{ true: colors.primary, false: colors.border }}
          thumbColor={colors.card}
        />
      </View>
      {value && children ? <View style={[styles.nested, { borderLeftColor: colors.border }]}>{children}</View> : null}
    </View>
  );
}

/** A label, the phone's own dropdown, and an optional hint. */
export function PickerField<T extends string>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint?: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <AppText weight="500">{label}</AppText>
      <View style={[styles.box, { borderColor: colors.border, backgroundColor: colors.background }]}>
        <Host matchContents={{ vertical: true }} style={styles.full}>
          <Picker selectedValue={value} onValueChange={(next) => onChange(next as T)} accessibilityLabel={label}>
            {options.map((option) => (
              <Picker.Item key={option.value} label={option.label} value={option.value} />
            ))}
          </Picker>
        </Host>
      </View>
      {hint ? (
        <AppText variant="caption" tone="muted">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

const toDate = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  const date = new Date();
  date.setHours(h || 0, m || 0, 0, 0);
  return date;
};
const toTime = (date: Date) =>
  `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;

/**
 * A time of day ("21:30"). iOS shows its compact picker in place; Android
 * shows the time as a button that opens the clock dialog.
 */
export function TimeField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (time: string) => void;
}) {
  const { language } = useLanguage();
  const { colors, scheme } = useTheme();
  const [open, setOpen] = useState(false);
  const shown = new Intl.DateTimeFormat(dateLocales[language], { hour: "numeric", minute: "2-digit" }).format(
    toDate(value),
  );
  const picker = (
    <DateTimePicker
      testID={`time-${label}`}
      value={toDate(value)}
      mode="time"
      display={Platform.OS === "ios" ? "compact" : "default"}
      presentation="dialog"
      locale={dateLocales[language].replace("-", "_")}
      themeVariant={scheme}
      accentColor={colors.primary}
      onValueChange={(_, date) => {
        setOpen(false);
        onChange(toTime(date));
      }}
      onDismiss={() => setOpen(false)}
    />
  );

  return (
    <View style={styles.field}>
      <AppText weight="500">{label}</AppText>
      {Platform.OS === "android" ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${label}, ${shown}`}
            onPress={() => setOpen(true)}
            style={({ pressed }) => [
              styles.box,
              styles.time,
              { borderColor: colors.border, backgroundColor: pressed ? colors.muted : colors.background },
            ]}
          >
            <AppText weight="600">{shown}</AppText>
          </Pressable>
          {open ? picker : null}
        </>
      ) : (
        <View style={styles.start}>{picker}</View>
      )}
    </View>
  );
}

/** The section's own save: pressable only when something changed, and it says how the last save went. */
export function SaveRow({
  label,
  dirty,
  saving,
  done,
  problem,
  onSave,
}: {
  label: string;
  dirty: boolean;
  saving: boolean;
  /** Said after a save, such as "Reminders saved". */
  done?: string | null;
  problem?: string | null;
  onSave: () => void;
}) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  let status = dirty ? t("settings.unsaved") : t("settings.upToDate");
  if (!dirty && done) status = done;
  return (
    <View style={[styles.save, { borderTopColor: colors.border }]}>
      {problem ? <FormAlert text={problem} /> : null}
      <AppText
        variant="caption"
        tone={!dirty && done ? "primary" : "muted"}
        weight={!dirty && done ? "600" : "400"}
        accessibilityLiveRegion="polite"
      >
        {status}
      </AppText>
      <Button label={label} loading={saving} disabled={!dirty} onPress={onSave} />
    </View>
  );
}

/** The space between rows inside a card, and the line between groups. */
export function Divider() {
  const { colors } = useTheme();
  return <View style={[styles.divider, { backgroundColor: colors.border }]} />;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  full: { width: "100%" },
  start: { alignItems: "flex-start" },
  switchBlock: { gap: spacing.md },
  switchRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: MIN_TOUCH },
  nested: { borderLeftWidth: 2, paddingLeft: spacing.md, marginLeft: spacing.xs, gap: spacing.md },
  field: { gap: spacing.xs },
  box: { borderWidth: 1, borderRadius: radius.md, minHeight: MIN_TOUCH, justifyContent: "center" },
  time: { paddingHorizontal: spacing.md, alignSelf: "flex-start", minWidth: 120 },
  save: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.md, gap: spacing.sm },
  divider: { height: StyleSheet.hairlineWidth },
});

// "Today's plan", the web's dark band (PlanBand): three things to do today,
// each ticked when done, with how many are left. Each opens its screen in the
// app; a step can still point at the website.
import { router, type Href } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, View } from "react-native";

import { fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { LoadingState } from "@/components/states";
import { openOnWeb } from "@/lib/web";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing } from "@/theme";

export interface PlanStep {
  id: string;
  label: string;
  done: boolean;
  /** An app route, or a page on the website. */
  open: { route: Href } | { web: string };
}

export function Plan({ steps, loading }: { steps: PlanStep[]; loading: boolean }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const done = steps.filter((s) => s.done).length;
  const allDone = done === steps.length;

  return (
    <View style={[styles.band, { backgroundColor: colors.band }]}>
      <View style={styles.head}>
        <AppText variant="heading" weight="600" accessibilityRole="header" style={{ color: colors["band-foreground"] }}>
          {t("blocks.planTitle")}
        </AppText>
        {loading ? null : (
          <AppText variant="caption" style={{ color: colors["band-muted-foreground"] }}>
            {allDone ? t("blocks.planAllDone") : fill(t("blocks.planProgress"), { done, total: steps.length })}
          </AppText>
        )}
      </View>
      {loading ? (
        <LoadingState compact />
      ) : (
        <View style={styles.steps}>
          {steps.map((step) => {
            const web = "web" in step.open ? step.open.web : null;
            return (
              <Pressable
                key={step.id}
                accessibilityRole={web ? "link" : "button"}
                accessibilityLabel={`${step.label}${step.done ? `, ${t("blocks.done")}` : ""}`}
                accessibilityHint={web ? t("mobile.opensWebsite") : undefined}
                onPress={() => ("web" in step.open ? void openOnWeb(step.open.web) : router.push(step.open.route))}
                style={({ pressed }) => [
                  styles.step,
                  { backgroundColor: pressed ? "#ffffff1f" : "#ffffff0d", borderColor: "#ffffff1f" },
                ]}
              >
                <View
                  style={[
                    styles.tick,
                    step.done
                      ? { backgroundColor: colors.success, borderColor: colors.success }
                      : { borderColor: colors["band-muted-foreground"] },
                  ]}
                >
                  {step.done ? (
                    <SymbolView name={{ ios: "checkmark", android: "check", web: "check" }} size={14} tintColor="#ffffff" />
                  ) : null}
                </View>
                <AppText
                  style={[
                    styles.label,
                    { color: step.done ? colors["band-muted-foreground"] : colors["band-foreground"] },
                    step.done && styles.struck,
                  ]}
                >
                  {step.label}
                </AppText>
                <SymbolView
                  name={
                    web
                      ? { ios: "arrow.up.right.square", android: "open_in_new", web: "open_in_new" }
                      : { ios: "chevron.right", android: "chevron_right", web: "chevron_right" }
                  }
                  size={18}
                  tintColor={colors["band-muted-foreground"]}
                />
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  band: { borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  head: { gap: spacing.xs },
  steps: { gap: spacing.sm },
  step: {
    minHeight: MIN_TOUCH + 4,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  tick: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  label: { flex: 1 },
  struck: { textDecorationLine: "line-through" },
});

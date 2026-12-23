// Today's affirmation, large, and the others under it. It changes at local
// midnight, as on the web.
import { StyleSheet, View } from "react-native";

import type { TranslationKey } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Card } from "@/components/card";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing } from "@/theme";

const KEYS: TranslationKey[] = [
  "coping.affirmation1",
  "coping.affirmation2",
  "coping.affirmation3",
  "coping.affirmation4",
  "coping.affirmation5",
  "coping.affirmation6",
];

/** The same pick as the web's: the local date counted as whole days. */
export const featuredIndex = (now: Date) =>
  Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000) % KEYS.length;

export function Affirmations() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const featured = featuredIndex(new Date());
  return (
    <Card title={t("coping.dailyAffirmations")} hint={t("coping.affirmationsHint")}>
      <View style={[styles.featured, { backgroundColor: colors.primary }]}>
        <AppText variant="caption" weight="600" style={{ color: colors["primary-foreground"] }}>
          {t("coping.todays")}
        </AppText>
        <AppText variant="title" weight="700" style={{ color: colors["primary-foreground"], textAlign: "center" }}>
          {t(KEYS[featured])}
        </AppText>
      </View>
      <View style={styles.list}>
        {KEYS.map((key, i) =>
          i === featured ? null : (
            <View key={key} style={[styles.item, { borderColor: colors.border, backgroundColor: colors.muted }]}>
              <AppText weight="500">{t(key)}</AppText>
            </View>
          ),
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  featured: { borderRadius: radius.lg, padding: spacing.xl, gap: spacing.sm, alignItems: "center" },
  list: { gap: spacing.sm, marginTop: spacing.sm },
  item: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: spacing.md },
});

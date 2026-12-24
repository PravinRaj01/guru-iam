// Settings → Sharing: the members this person blocked in the community (#289),
// each with Unblock. A block made from an anonymous post shows no name.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";

import { listBlocks, unblock } from "@guru/shared/api/communityService";
import { dateLocales, fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { dialog } from "@/components/dialog";
import { ErrorState, LoadingState } from "@/components/states";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

import { BLOCKS_KEY, FEED_KEY, refusal } from "@/screens/community/use-community";

export function BlockedMembers() {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const blocks = useQuery({ queryKey: BLOCKS_KEY, queryFn: listBlocks });

  const lift = useMutation({
    mutationFn: (blockId: string) => unblock(blockId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BLOCKS_KEY });
      void queryClient.invalidateQueries({ queryKey: FEED_KEY });
      dialog.alert(t("settings.blocked.unblocked"), t("settings.blocked.unblockedDesc"), undefined, {
        tone: "success",
      });
    },
    onError: (error) => {
      const { title, body } = refusal(error, t);
      dialog.alert(title, body, undefined, { tone: "error" });
    },
  });

  const day = new Intl.DateTimeFormat(dateLocales[language], { day: "numeric", month: "short", year: "numeric" });

  let body;
  if (blocks.isPending) body = <LoadingState compact />;
  else if (blocks.isError) body = <ErrorState onRetry={() => void blocks.refetch()} retrying={blocks.isFetching} />;
  else if (blocks.data.length === 0)
    body = (
      <AppText tone="muted" testID="blocked-empty">
        {t("settings.blocked.empty")}
      </AppText>
    );
  else
    body = blocks.data.map((block, index) => {
      const name = block.pseudonym ?? t("settings.blocked.anonymous");
      return (
        <View
          key={block.id}
          style={[styles.row, index > 0 && { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth }]}
        >
          <View style={[styles.icon, { backgroundColor: colors.muted }]}>
            <SymbolView
              name={{ ios: "nosign", android: "block", web: "block" }}
              size={18}
              tintColor={colors["muted-foreground"]}
            />
          </View>
          <View style={styles.flex}>
            <AppText weight="600" style={block.pseudonym ? undefined : styles.italic} numberOfLines={1}>
              {name}
            </AppText>
            <AppText variant="caption" tone="muted">
              {fill(t("settings.blocked.since"), { date: day.format(new Date(block.created_at)) })}
            </AppText>
          </View>
          <Button
            label={t("settings.blocked.unblock")}
            variant="outline"
            accessibilityHint={fill(t("settings.blocked.unblockName"), { name })}
            loading={lift.isPending && lift.variables === block.id}
            disabled={lift.isPending}
            onPress={() => lift.mutate(block.id)}
          />
        </View>
      );
    });

  return (
    <Card title={t("settings.blocked.title")} hint={t("settings.blocked.desc")}>
      {body}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1 },
  italic: { fontStyle: "italic" },
});

// Share a milestone (the web's ShareMilestoneDialog) as a sheet: days sober,
// or a finished goal when ?goal= is set. Post it to the community with an
// optional message (anonymous to start unless the privacy setting says
// otherwise), or send the picture outside Guru through the phone's share sheet.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { differenceInDays } from "date-fns";
import { useRef, useState } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, Switch, View } from "react-native";

import { createPost } from "@guru/shared/api/communityService";
import { getMyProfile } from "@guru/shared/api/profileService";
import { fill } from "@guru/shared/i18n";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { LoadingState } from "@/components/states";
import { TextField } from "@/components/text-field";
import { dialog } from "@/components/dialog";
import { tapSuccess } from "@/lib/haptics";
import { PROFILE_KEY } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { radius, spacing } from "@/theme";

import { MilestonePicture, sharePicture, type PictureHandle } from "./milestone-picture";
import { crisisPause, FEED_KEY, refusal, STATS_KEY } from "./use-community";

const MAX = 280;

export function ShareMilestone() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const { goal } = useLocalSearchParams<{ goal?: string }>();
  const profile = useQuery({ queryKey: PROFILE_KEY, queryFn: getMyProfile });
  const [message, setMessage] = useState("");
  // null until the member flips it: then the privacy setting decides.
  const [anonymousChoice, setAnonymousChoice] = useState<boolean | null>(null);
  const [posting, setPosting] = useState(false);
  const [sending, setSending] = useState(false);
  const picture = useRef<PictureHandle>(null);

  const start = profile.data?.sobriety_start_date;
  const days = start ? Math.max(0, differenceInDays(new Date(), new Date(start))) : 0;
  const anonymous = anonymousChoice ?? !profile.data?.privacy_settings?.share_milestones;
  const line = goal ? fill(t("community.shareGoal.default"), { goal }) : fill(t("community.share.default"), { days });

  const post = async (crisisOk = false) => {
    setPosting(true);
    try {
      // The server moderates the post and refuses it with a 422, or holds it
      // for the helplines with a 409 (#288).
      await createPost(
        { type: goal ? "goal_completed" : "milestone", message: message.trim() || line, anonymous },
        crisisOk,
      );
      tapSuccess();
      void queryClient.invalidateQueries({ queryKey: FEED_KEY });
      void queryClient.invalidateQueries({ queryKey: STATS_KEY });
      dialog.alert(
        t(goal ? "community.shareGoal.done" : "community.share.done"),
        t("community.share.doneDesc"),
        undefined,
        { tone: "success" },
      );
      router.back();
    } catch (error) {
      if (crisisPause(error, t, () => post(true))) return;
      const { title, body } = refusal(error, t, "community.share.failed");
      dialog.alert(title, body, undefined, { tone: "error" });
    } finally {
      setPosting(false);
    }
  };

  const shareOutside = async () => {
    if (!picture.current) return;
    setSending(true);
    try {
      const opened = await sharePicture(picture.current, t("mobile.community.shareOutside"));
      if (!opened)
        dialog.alert(t("community.share.failed"), t("mobile.community.shareOutsideFailed"), undefined, {
          tone: "error",
        });
    } catch {
      dialog.alert(t("community.share.failed"), t("mobile.community.shareOutsideFailed"), undefined, { tone: "error" });
    } finally {
      setSending(false);
    }
  };

  if (profile.isPending) return <LoadingState />;

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.heading}>
          <AppText variant="title" weight="700" accessibilityRole="header">
            {t(goal ? "community.shareGoal.title" : "community.share.title")}
          </AppText>
          <AppText tone="muted">
            {goal ? fill(t("community.shareGoal.desc"), { goal }) : fill(t("community.share.desc"), { days })}
          </AppText>
        </View>

        <View style={styles.field}>
          <TextField
            label={t("community.share.message")}
            accessory={
              <AppText variant="caption" tone="muted">
                {fill(t("community.share.left"), { count: MAX - message.length })}
              </AppText>
            }
            value={message}
            onChangeText={(value) => setMessage(value.slice(0, MAX))}
            placeholder={t("community.share.placeholder")}
            multiline
            editable={!posting}
          />
        </View>

        <View style={[styles.switchRow, { backgroundColor: colors.muted }]}>
          <View style={styles.flex}>
            <AppText weight="600">{t("community.share.anonymous")}</AppText>
            <AppText variant="caption" tone="muted">
              {t("community.share.anonymousHint")}
            </AppText>
          </View>
          <Switch
            accessibilityLabel={t("community.share.anonymous")}
            value={anonymous}
            onValueChange={setAnonymousChoice}
            disabled={posting}
            trackColor={{ true: colors.primary, false: colors.border }}
            thumbColor={colors.card}
          />
        </View>

        <Button
          label={t(goal ? "community.shareGoal.submit" : "community.share.submit")}
          loading={posting}
          onPress={() => void post()}
        />

        <View style={[styles.outside, { borderTopColor: colors.border }]}>
          <AppText weight="600">{t("mobile.community.pictureTitle")}</AppText>
          <AppText variant="caption" tone="muted">
            {t("mobile.community.pictureHint")}
          </AppText>
          <MilestonePicture
            ref={picture}
            line={goal ? line : t("sobriety.title")}
            big={goal ? undefined : String(days)}
          />
          <Button
            variant="outline"
            label={t("mobile.community.shareOutside")}
            loading={sending}
            onPress={() => void shareOutside()}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  heading: { gap: spacing.xs },
  field: { gap: spacing.xs },
  flex: { flex: 1 },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
  },
  outside: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.lg, gap: spacing.md },
});

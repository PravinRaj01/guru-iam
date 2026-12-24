// One shared milestone or finished goal (the web's MilestoneCard): who, how
// far along, when, the post, then Love and Comments. Your own posts can be
// edited or deleted; anyone else's reported or its writer blocked (#289).
// Tier colours tint the badge; its words carry the meaning.
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { deletePost, type CommunityPost } from "@guru/shared/api/communityService";
import { dateLocales, fill } from "@guru/shared/i18n";
import { daysInPost } from "@guru/shared/logic/milestones";
import { relativeTime } from "@guru/shared/logic/relativeTime";

import { AppText } from "@/components/app-text";
import { IconButton } from "@/components/icon-button";
import { dialog, OPTION_ICONS } from "@/components/dialog";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { MIN_TOUCH, radius, spacing, type Palette } from "@/theme";

import { refusal, safetyOptions, useLove } from "./use-community";

type Badge = { text: string; tone: keyof Palette };

export function PostCard({ post, onChanged }: { post: CommunityPost; onChanged: () => void }) {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const love = useLove();
  const [loving, setLoving] = useState(false);
  const goal = post.type === "goal_completed";
  const text = post.message ?? "";
  const anonymous = !!post.anonymous;
  const name = anonymous
    ? t("community.card.anonymous")
    : post.public_profiles?.pseudonym || t("community.card.member");
  const level = !anonymous ? post.public_profiles?.level : null;

  const tier = (days: number): Badge => {
    const n = (d: number) => fill(t("community.badge.days"), { days: d });
    if (days >= 365) return { text: t("community.badge.year"), tone: "chart-5" };
    if (days >= 180) return { text: t("community.badge.sixMonths"), tone: "chart-4" };
    if (days >= 90) return { text: n(90), tone: "chart-3" };
    if (days >= 30) return { text: n(30), tone: "chart-2" };
    if (days >= 7) return { text: n(7), tone: "chart-1" };
    return { text: t("community.badge.new"), tone: "primary" };
  };
  const badge: Badge = goal ? { text: t("community.badge.goal"), tone: "brand" } : tier(daysInPost(text));

  const toggleLove = async () => {
    if (loving) return;
    setLoving(true);
    try {
      await love(post);
    } catch (error) {
      const { title, body } = refusal(error, t);
      dialog.alert(title, body, undefined, { tone: "error" });
    } finally {
      setLoving(false);
    }
  };

  const remove = () =>
    dialog.alert(t("community.card.deleteTitle"), t("community.card.deleteDesc"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: async () => {
          try {
            await deletePost(post.id); // its comments and loves go with it
            onChanged();
          } catch (error) {
            const { title, body } = refusal(error, t);
            dialog.alert(title, body, undefined, { tone: "error" });
          }
        },
      },
    ]);

  const options = () =>
    dialog.alert(
      t("community.card.options"),
      undefined,
      [
        ...(post.is_mine
          ? [
              {
                text: t("common.edit"),
                icon: OPTION_ICONS.edit,
                onPress: () => router.push({ pathname: "/edit-post", params: { id: post.id, message: text } }),
              },
              { text: t("common.delete"), style: "destructive" as const, icon: OPTION_ICONS.delete, onPress: remove },
            ]
          : safetyOptions({ postId: post.id }, t, onChanged)),
        { text: t("common.cancel"), style: "cancel" },
      ],
      { sheet: true },
    );

  const openComments = () =>
    router.push({ pathname: "/post/[id]", params: { id: post.id, anonymous: anonymous ? "1" : "0" } });

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.head}>
        <View style={[styles.avatar, { backgroundColor: colors.muted }]}>
          <SymbolView
            name={{ ios: "person.fill", android: "person", web: "person" }}
            size={20}
            tintColor={colors["muted-foreground"]}
          />
        </View>
        <View style={styles.who}>
          <View style={styles.names}>
            <AppText weight="600">{name}</AppText>
            {level ? (
              <View style={[styles.badge, { borderColor: colors.border }]}>
                <AppText variant="caption">{fill(t("community.card.level"), { level })}</AppText>
              </View>
            ) : null}
            <View
              style={[
                styles.badge,
                { borderColor: `${colors[badge.tone]}66`, backgroundColor: `${colors[badge.tone]}26` },
              ]}
            >
              <AppText variant="caption" weight="600">
                {badge.text}
              </AppText>
            </View>
          </View>
          {post.created_at ? (
            <AppText variant="caption" tone="muted">
              {relativeTime(post.created_at, dateLocales[language])}
            </AppText>
          ) : null}
        </View>
        <IconButton
          icon={{ ios: "ellipsis", android: "more_vert", web: "more_vert" }}
          label={t("community.card.options")}
          onPress={options}
        />
      </View>

      <View style={[styles.body, { borderLeftColor: colors.primary, backgroundColor: `${colors.primary}0d` }]}>
        <SymbolView
          name={
            goal
              ? { ios: "target", android: "track_changes", web: "track_changes" }
              : { ios: "rosette", android: "workspace_premium", web: "workspace_premium" }
          }
          size={20}
          tintColor={colors.primary}
        />
        <AppText variant="heading" weight="600" tone="primary" style={styles.flex}>
          {text}
        </AppText>
      </View>

      <View style={[styles.actions, { borderTopColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t("community.card.love")}, ${post.love_count}`}
          accessibilityState={{ selected: post.loved_by_me, busy: loving }}
          onPress={() => void toggleLove()}
          style={[styles.action, post.loved_by_me && { backgroundColor: `${colors.destructive}1a` }]}
        >
          <SymbolView
            name={
              post.loved_by_me
                ? { ios: "heart.fill", android: "favorite", web: "favorite" }
                : { ios: "heart", android: "favorite_border", web: "favorite_border" }
            }
            size={18}
            tintColor={post.loved_by_me ? colors.destructive : colors["muted-foreground"]}
          />
          <AppText
            variant="caption"
            weight="600"
            style={{ color: post.loved_by_me ? colors.destructive : colors["muted-foreground"] }}
          >
            {post.love_count > 0 ? String(post.love_count) : t("community.card.love")}
          </AppText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t("community.card.comment")}, ${post.comment_count}`}
          onPress={openComments}
          style={styles.action}
        >
          <SymbolView
            name={{ ios: "bubble.left", android: "chat_bubble_outline", web: "chat_bubble_outline" }}
            size={18}
            tintColor={colors["muted-foreground"]}
          />
          <AppText variant="caption" weight="600" tone="muted">
            {post.comment_count > 0 ? String(post.comment_count) : t("community.card.comment")}
          </AppText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  head: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  who: { flex: 1, gap: 2 },
  names: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.xs },
  badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: spacing.sm, paddingVertical: 1 },
  body: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    borderLeftWidth: 4,
    borderTopRightRadius: radius.md,
    borderBottomRightRadius: radius.md,
    padding: spacing.md,
  },
  flex: { flex: 1 },
  actions: { flexDirection: "row", gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.sm },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: MIN_TOUCH,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
});

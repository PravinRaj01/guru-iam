// The picture shared outside Guru (MOBILE_PLAN.md §8): the milestone in big
// type with the Guru mark, never the member's name. It's shown in the share
// sheet first, so what goes out is what the member saw.
import { Image } from "expo-image";
import type { ComponentRef, Ref } from "react";
import { PixelRatio, Platform, StyleSheet, View } from "react-native";
import { captureRef } from "react-native-view-shot";
import * as Sharing from "expo-sharing";

import { AppText } from "@/components/app-text";
import { useTheme } from "@/providers/theme-provider";
import { fonts, radius, spacing } from "@/theme";

/** The native view behind the picture, which is what gets captured. */
export type PictureHandle = ComponentRef<typeof View>;

/** Square, so it fits stories and chats alike. */
const SIZE = 300;

export function MilestonePicture({ ref, line, big }: { ref?: Ref<PictureHandle>; line: string; big?: string }) {
  const { colors } = useTheme();
  return (
    <View
      ref={ref}
      collapsable={false}
      style={[styles.picture, { backgroundColor: colors.card, borderColor: `${colors.warning}66` }]}
    >
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: `${colors.warning}1f` }]} />
      {big ? (
        <AppText style={[styles.big, { color: colors["warning-strong"], fontFamily: fonts.display }]}>{big}</AppText>
      ) : null}
      <AppText variant="heading" weight="700" style={styles.line}>
        {line}
      </AppText>
      <View style={styles.brand}>
        <Image source={require("@/assets/images/logo.webp")} style={styles.logo} contentFit="contain" />
        <AppText variant="heading" display tone="primary">
          guru.
        </AppText>
      </View>
    </View>
  );
}

/** The shared picture's side, in pixels. */
export const PICTURE_PX = 1080;

/**
 * The size to ask view-shot for, so the file is PICTURE_PX square: Android
 * reads it as pixels, iOS as points and renders at the screen's scale.
 */
export const captureSize = (os: string = Platform.OS, ratio: number = PixelRatio.get()) =>
  os === "ios" ? PICTURE_PX / ratio : PICTURE_PX;

/** Captures the picture at 1080 px and opens the phone's share sheet. False if the phone can't share. */
export async function sharePicture(view: PictureHandle, dialogTitle: string): Promise<boolean> {
  if (!(await Sharing.isAvailableAsync())) return false;
  const side = captureSize();
  const uri = await captureRef(view, { result: "tmpfile", format: "png", quality: 1, width: side, height: side });
  await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle, UTI: "public.png" });
  return true;
}

const styles = StyleSheet.create({
  picture: {
    width: SIZE,
    height: SIZE,
    alignSelf: "center",
    borderWidth: 2,
    borderRadius: radius.lg,
    padding: spacing.xl,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    overflow: "hidden",
  },
  big: { fontSize: 88, lineHeight: 100 },
  line: { textAlign: "center" },
  brand: { position: "absolute", bottom: spacing.lg, flexDirection: "row", alignItems: "center", gap: spacing.xs },
  logo: { width: 24, height: 24 },
});

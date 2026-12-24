// One Settings section on its own screen. Sections that change the profile
// wait for it; the rest (appearance, AI, account) show at once.
import { useHeaderHeight } from "expo-router/react-navigation";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from "react-native";

import type { Profile } from "@guru/shared/api/profileService";

import { ErrorState, LoadingState } from "@/components/states";
import { useTheme } from "@/providers/theme-provider";
import { spacing } from "@/theme";

import { AccountSettings } from "./account";
import { AiModel } from "./ai-model";
import { AiPrivacy } from "./ai-privacy";
import { AppearanceSettings } from "./appearance";
import { CoachSettings } from "./coach";
import { ProfileSettings } from "./profile";
import { RemindersSettings } from "./reminders";
import type { SettingsSectionId } from "./sections";
import { SharingSettings } from "./sharing";
import { useProfile } from "./use-save-profile";

function WithProfile({ children }: { children: (profile: Profile) => ReactNode }) {
  const profile = useProfile();
  if (profile.isPending) return <LoadingState compact />;
  if (!profile.data) return <ErrorState onRetry={() => void profile.refetch()} retrying={profile.isFetching} />;
  return <>{children(profile.data)}</>;
}

export function SettingsSection({ id }: { id: SettingsSectionId }) {
  const { colors } = useTheme();
  // The section sits under the stack header, which the keyboard offset must include.
  const headerHeight = useHeaderHeight();
  const panes: Record<SettingsSectionId, ReactNode> = {
    profile: <WithProfile>{(p) => <ProfileSettings profile={p} />}</WithProfile>,
    appearance: <AppearanceSettings />,
    reminders: <WithProfile>{(p) => <RemindersSettings profile={p} />}</WithProfile>,
    coach: <WithProfile>{(p) => <CoachSettings profile={p} />}</WithProfile>,
    sharing: <WithProfile>{(p) => <SharingSettings profile={p} />}</WithProfile>,
    ai: (
      <>
        <AiPrivacy />
        <AiModel />
      </>
    ),
    account: <AccountSettings />,
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={headerHeight}
      style={styles.flex}
    >
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {panes[id]}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
});

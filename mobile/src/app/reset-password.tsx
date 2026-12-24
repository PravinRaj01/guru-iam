import { useLocalSearchParams } from "expo-router";

import { ResetPassword } from "@/screens/email-links/reset-password";

// Opened by the reset email's link (App Links), signed in or not.
export default function ResetPasswordScreen() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  return <ResetPassword token={token} />;
}

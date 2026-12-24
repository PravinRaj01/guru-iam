import { useLocalSearchParams } from "expo-router";

import { ConfirmEmail } from "@/screens/email-links/confirm-email";

// Opened by the confirmation email's link (App Links), signed in or not.
export default function ConfirmEmailScreen() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  return <ConfirmEmail token={token} />;
}

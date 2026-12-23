// Native Google sign-in on Android (Credential Manager), through
// react-native-nitro-google-signin. The result is the same Google ID token the
// website's button gives, so the API's /auth/google handles both.
//
// The native half only exists in builds made after it was added. An older
// development build still loads the new JavaScript from Metro, so the module is
// loaded here inside a try: without it the Google button stays hidden instead of
// the app crashing. iOS waits for its own client ID (MOBILE_PLAN.md B2).
import { Platform } from "react-native";
import type * as GoogleSignInModule from "react-native-nitro-google-signin";

import { GOOGLE_WEB_CLIENT_ID } from "@/lib/api";

type GoogleSignIn = typeof GoogleSignInModule;

function load(): GoogleSignIn | null {
  if (Platform.OS !== "android") return null;
  try {
    // A plain import would throw at startup in a build without the module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const google = require("react-native-nitro-google-signin") as GoogleSignIn;
    google.GoogleOneTapSignIn.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
    return google;
  } catch {
    return null;
  }
}

const google = load();

/** Whether this build can sign in with Google. */
export const googleSignInAvailable = google !== null;

/**
 * Asks Google for an ID token: first a saved account (one tap), then the account
 * picker, then Google's own sign-in screen when the phone has no account yet.
 * Resolves null when the person closes the dialog. Throws the library's error
 * (with a `code`) when Google refuses, for example without Play Services.
 */
export async function getGoogleIdToken(): Promise<string | null> {
  if (!google) throw new Error("Google sign-in isn't in this build.");
  const { GoogleOneTapSignIn, isErrorWithCode, isNoSavedCredentialFoundResponse, isSuccessResponse, statusCodes } = google;
  try {
    await GoogleOneTapSignIn.checkPlayServices();
    let response = await GoogleOneTapSignIn.signIn();
    if (isNoSavedCredentialFoundResponse(response)) response = await GoogleOneTapSignIn.createAccount();
    if (isNoSavedCredentialFoundResponse(response)) response = await GoogleOneTapSignIn.presentExplicitSignIn();
    if (!isSuccessResponse(response)) return null;
    return response.data.idToken;
  } catch (error) {
    // Closing the dialog usually comes back as a "cancelled" response, but some
    // Credential Manager paths reject with this code instead.
    if (isErrorWithCode(error) && error.code === statusCodes.SIGN_IN_CANCELLED) return null;
    throw error;
  }
}

/**
 * Forgets the chosen account on this phone, so after signing out the next
 * sign-in asks which account instead of picking the last one by itself.
 */
export async function forgetGoogleAccount(): Promise<void> {
  if (!google) return;
  try {
    await google.GoogleOneTapSignIn.signOut();
  } catch {
    // Nothing to forget, or Play Services is busy: the Guru sign-out is done.
  }
}

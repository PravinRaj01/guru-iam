// Small values kept on the phone: the session (from M2), the theme and the
// language. SecureStore's synchronous calls let the shared API client read the
// session without awaiting (MOBILE_PLAN.md §5).
import * as SecureStore from "expo-secure-store";

import type { SessionStorage } from "@guru/shared/api/client";

export const deviceStorage: SessionStorage = {
  getItem(key) {
    try {
      // An empty string marks a removed value (see removeItem).
      return SecureStore.getItem(key) || null;
    } catch {
      // The key was invalidated (e.g. the device lock changed): treat as unset.
      return null;
    }
  },
  setItem(key, value) {
    try {
      SecureStore.setItem(key, value);
    } catch (error) {
      console.warn(`Couldn't save ${key} on this device`, error);
    }
  },
  removeItem(key) {
    // SecureStore can only delete asynchronously, and a delete still queued
    // could wipe a value saved right after it (sign out, then straight back
    // in). Writing an empty value is synchronous and reads back as unset.
    try {
      SecureStore.setItem(key, "");
    } catch {
      // Nothing to remove.
    }
  },
};

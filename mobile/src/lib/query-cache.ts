// The last data the app loaded, kept on the phone (MOBILE_PLAN.md §11), so
// Today opens straight away and still shows something without signal. It's
// in the app's private storage, like the website's cache in the browser, and
// is removed on sign-out.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import type { PersistQueryClientOptions } from "@tanstack/react-query-persist-client";

/** How long saved data is worth showing. Queries must stay in memory as long. */
export const CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

export const queryPersister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: "guru.query-cache",
  // Writes are batched: a burst of fetches is saved once.
  throttleTime: 1000,
});

export const persistOptions: Omit<PersistQueryClientOptions, "queryClient"> = {
  persister: queryPersister,
  maxAge: CACHE_MAX_AGE,
  // Raise when the shape of saved data changes, so old saves are dropped.
  buster: "1",
};

/** Forgets the saved data, at sign-out. */
export async function clearSavedData(): Promise<void> {
  try {
    await queryPersister.removeClient();
  } catch {
    // Storage unavailable: nothing was saved there either.
  }
}

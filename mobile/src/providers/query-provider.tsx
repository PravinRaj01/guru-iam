// React Query, as on the web. A phone has no window focus, so coming back to
// the app counts as focus and refreshes stale data. The cache is saved on the
// phone (lib/query-cache), so the app opens with the last data it loaded.
import { QueryClient, focusManager } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { useEffect, useState, type ReactNode } from "react";
import { AppState, Platform } from "react-native";

import { CACHE_MAX_AGE, persistOptions } from "@/lib/query-cache";

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        // Kept in memory as long as it's kept on the phone, or it would be
        // dropped before it could be saved.
        defaultOptions: { queries: { staleTime: 30_000, gcTime: CACHE_MAX_AGE, retry: 1 } },
      }),
  );

  useEffect(() => {
    if (Platform.OS === "web") return;
    const subscription = AppState.addEventListener("change", (state) => focusManager.setFocused(state === "active"));
    return () => subscription.remove();
  }, []);

  return (
    <PersistQueryClientProvider client={client} persistOptions={persistOptions}>
      {children}
    </PersistQueryClientProvider>
  );
}

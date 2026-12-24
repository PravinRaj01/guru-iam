// Test helpers: a fake API behind the shared client, and the app's providers
// around a screen. Tests never call the real API.
import "@/lib/api";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react-native";
import { useState, type ReactElement, type ReactNode } from "react";

import { SESSION_STORAGE_KEY, type AuthUser, type Session, type SessionResponse } from "@guru/shared/api/client";
import type { Profile } from "@guru/shared/api/profileService";

import { DialogHost } from "@/components/dialog";
import { deviceStorage } from "@/lib/storage";
import { AuthProvider } from "@/providers/auth-provider";
import { LanguageProvider } from "@/providers/language-provider";
import { LockProvider } from "@/providers/lock-provider";
import { PushProvider } from "@/providers/push-provider";
import { ThemeProvider } from "@/providers/theme-provider";

export const user = (overrides: Partial<AuthUser> = {}): AuthUser => ({
  id: "user-1",
  email: "kavi@example.com",
  roles: ["user"],
  created_at: "2026-12-01T00:00:00Z",
  has_password: true,
  ...overrides,
});

export const sessionResponse = (overrides: Partial<SessionResponse> = {}): SessionResponse => ({
  access_token: "access",
  refresh_token: "refresh",
  token_type: "bearer",
  expires_in: 900,
  user: user(),
  ...overrides,
});

export const profile = (overrides: Partial<Profile> = {}): Profile => ({
  id: "user-1",
  pseudonym: "Kavi",
  sobriety_start_date: "2026-12-01T00:00:00Z",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  privacy_settings: null,
  addiction_type: "alcohol",
  background_image_url: null,
  onboarding_completed: true,
  xp: 0,
  level: 1,
  level_celebrated: 1,
  points: 0,
  current_streak: 0,
  longest_streak: 0,
  last_check_in: null,
  notification_preferences: null,
  preferred_language: "en",
  ...overrides,
});

/** A session saved on the phone, as if signed in on an earlier launch. */
export function saveSession(overrides: Partial<Session> = {}) {
  const saved: Session = { ...sessionResponse(), expires_at: Math.floor(Date.now() / 1000) + 900, ...overrides };
  deviceStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(saved));
}

type Reply = { status?: number; body?: unknown } | Error;
/** Gets the JSON body, or the FormData itself for an upload. */
type Handler = (body: unknown) => Reply;

/**
 * Replaces fetch. Keys are "METHOD /path" under the API base; anything else
 * fails the test loudly. Returns the mock, to check what was called.
 */
export function fakeApi(routes: Record<string, Reply | Handler>) {
  const mock = jest.fn(async (url: string, init?: { method?: string; body?: unknown }) => {
    const path = new URL(url).pathname.replace(/^\/api\/v1/, "");
    const key = `${init?.method ?? "GET"} ${path}`;
    const route = routes[key];
    if (!route) throw new Error(`Unexpected request: ${key}`);
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    const reply = typeof route === "function" ? route(body) : route;
    if (reply instanceof Error) throw reply;
    const status = reply.status ?? 200;
    return { ok: status < 400, status, text: async () => (reply.body === undefined ? "" : JSON.stringify(reply.body)) };
  });
  globalThis.fetch = mock as unknown as typeof fetch;
  return mock;
}

/**
 * A query cache like each test gets; pass one in to start with data already
 * there. `gcTime: Infinity` schedules no garbage-collection timer: the
 * default 5-minute one kept Jest running after a test file finished (#230).
 * Each test gets a fresh cache, so nothing piles up.
 */
export const testQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });

/** The app's providers, with a fresh query cache for each test unless one is given. */
export function Providers({ children, queryClient }: { children: ReactNode; queryClient?: QueryClient }) {
  const [client] = useState(() => queryClient ?? testQueryClient());
  return (
    <QueryClientProvider client={client}>
      <LanguageProvider>
        <ThemeProvider>
          <AuthProvider>
            <PushProvider>
              <LockProvider>
                {children}
                <DialogHost />
              </LockProvider>
            </PushProvider>
          </AuthProvider>
        </ThemeProvider>
      </LanguageProvider>
    </QueryClientProvider>
  );
}

export function renderWithProviders(ui: ReactElement, { queryClient }: { queryClient?: QueryClient } = {}) {
  return render(<Providers queryClient={queryClient}>{ui}</Providers>);
}

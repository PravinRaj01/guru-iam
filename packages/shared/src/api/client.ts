// Client for the FastAPI backend (MIGRATION_PLAN.md §4), shared by the web
// app and the phone app (MOBILE_PLAN.md §5).
//
// It keeps the signed-in session in the storage each app gives it
// (localStorage on the web, so every tab shares it; SecureStore on a phone) and
// renews the 15-minute access token with the 30-day refresh token: before a
// request when the token is about to run out, and once more if a request still
// comes back 401. The backend rotates the refresh token on every use, so only
// one renewal may run at a time (see refreshSession).
//
// Each app calls configureApi once at start-up, before any request. It throws
// on failure instead of returning { data, error }.

/** Synchronous key-value storage for the session. */
export interface SessionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ApiConfig {
  /** Where the API lives, e.g. http://localhost:8000/api/v1. */
  baseUrl: string;
  storage: SessionStorage;
  /**
   * Runs fn while holding the lock called `name`, so only one renewal runs at
   * a time across every copy of the app sharing the storage (browser tabs).
   * Without it fn runs straight away, which is enough for a single copy.
   */
  lock?: <T>(name: string, fn: () => Promise<T>) => Promise<T>;
  /**
   * Calls back when another copy of the app (a browser tab) changes the
   * storage: the key (null when it was cleared) and its old value. Returns a
   * function that stops watching.
   */
  watchStorage?: (onChange: (key: string | null, oldValue: string | null) => void) => () => void;
}

let config: ApiConfig | null = null;
let stopWatching: (() => void) | null = null;

const settings = (): ApiConfig => {
  if (!config) throw new Error("configureApi() must run before the API is used.");
  return config;
};

/** The base URL the client was configured with. */
export const apiBaseUrl = (): string => settings().baseUrl;

export type AppRole = "admin" | "moderator" | "user";

export interface AuthUser {
  id: string;
  email: string;
  roles: AppRole[];
  created_at: string;
  /** False for an account that only signs in with Google (#168). */
  has_password?: boolean;
  /** True while email is set up on the server and this address isn't confirmed (#145). */
  needs_email_confirmation?: boolean;
}

// Same field names as the backend's SessionResponse, plus expires_at (seconds since
// the epoch).
export interface Session {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  expires_at: number;
  user: AuthUser;
}

export type SessionResponse = Omit<Session, "expires_at">;

export class ApiError extends Error {
  status: number;
  detail: unknown;

  constructor(status: number, detail: unknown, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

// ---------------------------------------------------------------------------
// Session storage

export const SESSION_STORAGE_KEY = "guru_session";

const parseSession = (value: string | null): Session | null => {
  try {
    return value ? (JSON.parse(value) as Session) : null;
  } catch {
    return null;
  }
};

export const getStoredSession = (): Session | null => {
  const { storage } = settings();
  const raw = storage.getItem(SESSION_STORAGE_KEY);
  if (!raw) return null;
  const session = parseSession(raw);
  if (!session) storage.removeItem(SESSION_STORAGE_KEY);
  return session;
};

type SessionListener = (session: Session | null) => void;
const sessionListeners = new Set<SessionListener>();

// Fires when the signed-in user changes: sign-in, sign-out, a refresh token the
// server refused, or any of those in another tab. A plain token renewal for
// the same user doesn't fire it.
export const onSessionChange = (listener: SessionListener): (() => void) => {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
};

const notify = (session: Session | null) => {
  sessionListeners.forEach((listener) => listener(session));
};

export const saveSession = (response: SessionResponse): Session => {
  const before = getStoredSession();
  const session: Session = {
    ...response,
    expires_at: Math.floor(Date.now() / 1000) + response.expires_in,
  };
  settings().storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  if (before?.user.id !== session.user.id) notify(session);
  return session;
};

/** Swaps in a fresher copy of the signed-in user, e.g. once their email is
 * confirmed, and tells the listeners even though the id is the same. */
export const updateStoredUser = (user: AuthUser): void => {
  const session = getStoredSession();
  if (!session || session.user.id !== user.id) return;
  const updated = { ...session, user };
  settings().storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(updated));
  notify(updated);
};

export const clearSession = (): void => {
  const { storage } = settings();
  const hadSession = storage.getItem(SESSION_STORAGE_KEY) !== null;
  storage.removeItem(SESSION_STORAGE_KEY);
  if (hadSession) notify(null);
};

/** Sets up the client. Each app calls it once at start-up. */
export const configureApi = (next: ApiConfig): void => {
  stopWatching?.();
  config = next;
  // Another tab signed in or out: tell the listeners here too.
  stopWatching =
    next.watchStorage?.((key, oldValue) => {
      if (key !== SESSION_STORAGE_KEY && key !== null) return;
      const before = key === null ? null : parseSession(oldValue);
      const after = getStoredSession();
      if (before?.user.id !== after?.user.id) notify(after);
    }) ?? null;
};

// ---------------------------------------------------------------------------
// Token renewal

// Renew when fewer than this many seconds are left, so a request never leaves
// with a token that expires on the way.
const RENEW_BEFORE_SECONDS = 30;

let refreshInFlight: Promise<Session | null> | null = null;

// Holds the app's lock (on the web, one shared by every tab) while fn runs.
// Without it two tabs could send the same refresh token; the server refuses
// the second one.
const withRefreshLock = <T>(fn: () => Promise<T>): Promise<T> => {
  const { lock } = settings();
  return lock ? lock("guru-refresh", fn) : fn();
};

/**
 * Swap the stored refresh token for a new session.
 *
 * `seenRefreshToken` is the token the caller found stale. If the stored one has
 * changed by the time the lock is held, another tab already renewed it and that
 * session is returned as it is.
 *
 * Resolves to null when the server refuses the refresh token (the session is
 * then cleared). Rejects on network or server errors, keeping the session.
 */
export const refreshSession = (seenRefreshToken?: string): Promise<Session | null> => {
  if (!refreshInFlight) {
    refreshInFlight = withRefreshLock(async () => {
      const current = getStoredSession();
      if (!current) return null;
      if (seenRefreshToken && current.refresh_token !== seenRefreshToken) return current;

      const response = await fetch(`${settings().baseUrl}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: current.refresh_token }),
      });
      if (response.status === 401 || response.status === 422) {
        clearSession();
        return null;
      }
      if (!response.ok) {
        throw new ApiError(response.status, null, `Session renewal failed (${response.status})`);
      }
      return saveSession((await response.json()) as SessionResponse);
    }).finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
};

/**
 * The stored session, renewed first if its access token is about to expire.
 * Null when signed out or when the server no longer accepts the session.
 */
export const getValidSession = async (): Promise<Session | null> => {
  const session = getStoredSession();
  if (!session) return null;
  if (session.expires_at - Date.now() / 1000 > RENEW_BEFORE_SECONDS) return session;
  try {
    return await refreshSession(session.refresh_token);
  } catch {
    // Offline or a server error: keep the session. The request will fail on
    // its own and the next one tries again.
    return getStoredSession();
  }
};

// ---------------------------------------------------------------------------
// Requests

interface RequestOptions {
  /** A list repeats the key (?type=a&type=b). */
  params?: Record<string, string | number | boolean | readonly string[] | undefined>;
  signal?: AbortSignal;
  // false for the auth routes that must not carry or renew a token.
  auth?: boolean;
}

const buildUrl = (path: string, params?: RequestOptions["params"]): string => {
  const query = new URLSearchParams();
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (Array.isArray(value)) for (const item of value) query.append(key, item);
      else if (value !== undefined) query.set(key, String(value));
    }
  }
  const search = query.toString();
  return `${settings().baseUrl}${path}${search ? `?${search}` : ""}`;
};

async function request<T>(
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  { params, signal, body, auth = true }: RequestOptions & { body?: unknown } = {},
): Promise<T> {
  // FormData (file uploads) must not get a JSON Content-Type or body: the
  // browser sets the multipart boundary only when neither is set.
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;

  const send = (accessToken?: string) => {
    const headers: Record<string, string> = {};
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    if (body !== undefined && !isFormData) headers["Content-Type"] = "application/json";
    return fetch(buildUrl(path, params), {
      method,
      headers,
      body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
      signal,
    });
  };

  const session = auth ? await getValidSession() : null;
  let response = await send(session?.access_token);

  // The token was refused even though it looked valid (revoked, or the clock
  // is off): renew once and retry.
  if (response.status === 401 && session) {
    const renewed = await refreshSession(session.refresh_token).catch(() => null);
    if (renewed) response = await send(renewed.access_token);
  }

  // 204 No Content and other empty bodies have nothing to parse.
  const raw = await response.text();
  let parsed: unknown = null;
  if (raw) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = raw;
    }
  }

  if (!response.ok) {
    const detail =
      parsed && typeof parsed === "object" && "detail" in parsed
        ? (parsed as { detail: unknown }).detail
        : parsed;
    // FastAPI validation errors (422) carry a list of { loc, msg }.
    const firstValidationMsg =
      Array.isArray(detail) && typeof detail[0]?.msg === "string" ? (detail[0].msg as string) : null;
    const message =
      typeof detail === "string"
        ? detail
        : firstValidationMsg ?? `Request to ${path} failed with status ${response.status}`;
    throw new ApiError(response.status, detail, message);
  }

  return parsed as T;
}

export const apiClient = {
  get: <T>(path: string, options?: RequestOptions) => request<T>("GET", path, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("POST", path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("PATCH", path, { ...options, body }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("PUT", path, { ...options, body }),
  delete: <T>(path: string, options?: RequestOptions) => request<T>("DELETE", path, options),
};

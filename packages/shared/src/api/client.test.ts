// The shared client set up the way the phone app will set it up (MOBILE_PLAN.md
// §5): its own storage and lock, no localStorage, no navigator.locks.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiClient,
  configureApi,
  getStoredSession,
  onSessionChange,
  saveSession,
  type ApiConfig,
  type SessionStorage,
} from "./client";

const memoryStorage = (): SessionStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
};

const session = (userId: string, expiresIn = 900) => ({
  access_token: `access-${userId}`,
  refresh_token: `refresh-${userId}`,
  token_type: "bearer",
  expires_in: expiresIn,
  user: { id: userId, email: `${userId}@example.com`, roles: ["user" as const], created_at: "2026-01-01T00:00:00Z" },
});

const reply = (status: number, body?: unknown) =>
  vi.fn(async (_url: string, _init?: RequestInit) => new Response(body === undefined ? null : JSON.stringify(body), { status }));

let storage: ReturnType<typeof memoryStorage>;

beforeEach(() => {
  storage = memoryStorage();
  configureApi({ baseUrl: "https://api.example/api/v1", storage });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("shared API client with app storage", () => {
  it("keeps the session in the storage it was given", () => {
    saveSession(session("a"));
    expect(storage.data.has("guru_session")).toBe(true);
    expect(getStoredSession()?.user.id).toBe("a");
  });

  it("builds query strings without window", async () => {
    const fetchMock = reply(200, []);
    vi.stubGlobal("fetch", fetchMock);
    await apiClient.get("/posts", { params: { type: ["milestone", "goal_completed"], limit: 3, skip: undefined } });
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.example/api/v1/posts?type=milestone&type=goal_completed&limit=3");
  });

  it("renews an expiring token inside the lock it was given", async () => {
    const lock = vi.fn((_name: string, fn: () => Promise<unknown>) => fn());
    configureApi({ baseUrl: "https://api.example/api/v1", storage, lock: lock as ApiConfig["lock"] });
    saveSession(session("a", 5));
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith("/auth/refresh")
        ? new Response(JSON.stringify({ ...session("a"), access_token: "renewed" }), { status: 200 })
        : new Response("{}", { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await apiClient.get("/me");

    expect(lock).toHaveBeenCalledWith("guru-refresh", expect.any(Function));
    const [, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer renewed");
  });

  it("tells listeners when another copy signs out", () => {
    let fire: (key: string | null, oldValue: string | null) => void = () => {};
    configureApi({
      baseUrl: "https://api.example/api/v1",
      storage,
      watchStorage: (onChange) => {
        fire = onChange;
        return () => {};
      },
    });
    saveSession(session("a"));
    const old = storage.getItem("guru_session");
    const listener = vi.fn();
    const stop = onSessionChange(listener);

    storage.removeItem("guru_session");
    fire("guru_session", old);

    expect(listener).toHaveBeenCalledWith(null);
    stop();
  });
});

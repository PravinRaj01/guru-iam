import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook, waitFor } from "@testing-library/react-native";

import { SESSION_STORAGE_KEY } from "@guru/shared/api/client";

import { deviceStorage } from "@/lib/storage";
import { useAuth } from "@/providers/auth-provider";
import { Providers, fakeApi, profile, saveSession, sessionResponse } from "@/test-utils";

const renderAuth = () => renderHook(() => useAuth(), { wrapper: Providers });

describe("AuthProvider", () => {
  it("starts signed out with nothing saved", async () => {
    fakeApi({});
    const { result } = await renderAuth();
    expect(result.current.status).toBe("signedOut");
  });

  it("opens the app for a saved session once the profile is loaded", async () => {
    saveSession();
    fakeApi({ "GET /profiles/me": { body: profile() } });
    const { result } = await renderAuth();
    await waitFor(() => expect(result.current.status).toBe("signedIn"));
    expect(result.current.user?.email).toBe("kavi@example.com");
  });

  it("lets a saved session in when the profile can't be loaded offline", async () => {
    saveSession();
    fakeApi({ "GET /profiles/me": new TypeError("Network request failed") });
    const { result } = await renderAuth();
    await waitFor(() => expect(result.current.status).toBe("signedIn"));
  });

  it("opens the app after a sign-in even when the profile can't be loaded", async () => {
    fakeApi({
      "POST /auth/login": { body: sessionResponse() },
      "GET /profiles/me": new TypeError("Network request failed"),
    });
    const { result } = await renderAuth();
    await act(() => result.current.signIn("kavi@example.com", "secret-pass"));
    expect(result.current.status).toBe("signedIn");
  });

  it("signs out a saved session the server no longer accepts", async () => {
    saveSession({ expires_at: Math.floor(Date.now() / 1000) - 10 });
    fakeApi({ "POST /auth/refresh": { status: 401, body: { detail: "Invalid refresh token" } } });
    const { result } = await renderAuth();
    await waitFor(() => expect(result.current.status).toBe("signedOut"));
    expect(deviceStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
  });

  it("sends a new account to onboarding, and into the app once it's done", async () => {
    fakeApi({
      "POST /auth/signup": { status: 201, body: sessionResponse() },
      "GET /profiles/me": { body: profile({ onboarding_completed: false }) },
    });
    const { result } = await renderAuth();

    await act(() => result.current.signUp("kavi@example.com", "a long passphrase", "Kavi", "en"));
    expect(result.current.status).toBe("onboarding");

    await act(async () => result.current.finishOnboarding(profile()));
    expect(result.current.status).toBe("signedIn");
  });

  it("signs out: revokes the session on the server and forgets it here", async () => {
    saveSession();
    const api = fakeApi({ "GET /profiles/me": { body: profile() }, "POST /auth/logout": { status: 204 } });
    const { result } = await renderAuth();
    await waitFor(() => expect(result.current.status).toBe("signedIn"));

    await act(() => result.current.signOut());

    expect(result.current.status).toBe("signedOut");
    expect(deviceStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(api).toHaveBeenCalledWith(expect.stringContaining("/auth/logout"), expect.objectContaining({ method: "POST" }));
  });

  it("removes the data saved on the phone when signing out", async () => {
    await AsyncStorage.setItem("guru.query-cache", "{\"clientState\":{}}");
    saveSession();
    fakeApi({ "GET /profiles/me": { body: profile() }, "POST /auth/logout": { status: 204 } });
    const { result } = await renderAuth();
    await waitFor(() => expect(result.current.status).toBe("signedIn"));

    await act(() => result.current.signOut());

    expect(await AsyncStorage.getItem("guru.query-cache")).toBeNull();
  });
});

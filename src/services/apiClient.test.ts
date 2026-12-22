import { describe, expect, it, vi } from "vitest";
import { ApiError, apiClient } from "./apiClient";

const reply = (status: number, body?: unknown) =>
  vi.fn().mockResolvedValue(
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );

const failure = async (promise: Promise<unknown>): Promise<ApiError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("expected the request to fail");
};

describe("apiClient", () => {
  it("sends JSON and returns the parsed reply", async () => {
    const fetchMock = reply(200, { url: "https://accounts.example/consent" });
    vi.stubGlobal("fetch", fetchMock);

    const result = await apiClient.post<{ url: string }>("/things", { ai_consent: true }, { auth: false });

    expect(result).toEqual({ url: "https://accounts.example/consent" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8000/api/v1/things");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(init.body).toBe('{"ai_consent":true}');
  });

  it("puts query parameters in the URL and skips undefined ones", async () => {
    const fetchMock = reply(200, []);
    vi.stubGlobal("fetch", fetchMock);

    await apiClient.get("/logs", { auth: false, params: { days: 7, source: undefined } });

    expect(fetchMock.mock.calls[0][0]).toBe("http://localhost:8000/api/v1/logs?days=7");
  });

  it("repeats a key for a list value", async () => {
    const fetchMock = reply(200, []);
    vi.stubGlobal("fetch", fetchMock);

    await apiClient.get("/posts", { auth: false, params: { type: ["milestone", "goal_completed"], limit: 3 } });

    expect(fetchMock.mock.calls[0][0]).toBe("http://localhost:8000/api/v1/posts?type=milestone&type=goal_completed&limit=3");
  });

  it("returns null for an empty reply", async () => {
    vi.stubGlobal("fetch", reply(204));
    await expect(apiClient.delete("/things/1", { auth: false })).resolves.toBeNull();
  });

  it("throws the server's detail as an ApiError with its status", async () => {
    vi.stubGlobal("fetch", reply(400, { detail: "Agree first." }));

    const error = await failure(apiClient.post("/things", {}, { auth: false }));

    expect(error.status).toBe(400);
    expect(error.message).toBe("Agree first.");
    expect(error.detail).toBe("Agree first.");
  });

  it("uses the first message of a validation error", async () => {
    vi.stubGlobal("fetch", reply(422, { detail: [{ loc: ["body", "consent"], msg: "Field required" }] }));

    const error = await failure(apiClient.put("/things", {}, { auth: false }));

    expect(error.status).toBe(422);
    expect(error.message).toBe("Field required");
  });

  it("names the route when the reply has no readable detail", async () => {
    vi.stubGlobal("fetch", reply(500, { oops: true }));

    const error = await failure(apiClient.get("/things", { auth: false }));

    expect(error.message).toBe("Request to /things failed with status 500");
  });
});

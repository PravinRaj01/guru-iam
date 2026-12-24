import { ApiError } from "@guru/shared/api/client";
import { translations, type TranslationKey } from "@guru/shared/i18n";

import { authProblem } from "@/lib/auth-errors";
import { isNetworkError, problemText } from "@/lib/problem";

const en = translations.en;
const t = (key: TranslationKey) => en[key];

// What the app's fetch throws when there's no connection: expo/fetch wraps the
// native failure, React Native's own fetch throws a TypeError.
const expoOffline = new Error("fetch failed: Unable to resolve host");
const rnOffline = new TypeError("Network request failed");

describe("isNetworkError", () => {
  it("knows a request that never got through", () => {
    expect(isNetworkError(expoOffline)).toBe(true);
    expect(isNetworkError(rnOffline)).toBe(true);
  });

  it("doesn't take a bug in the app, or a server answer, for being offline", () => {
    expect(isNetworkError(new Error("Unsupported FormDataPart implementation"))).toBe(false);
    expect(isNetworkError(new TypeError("undefined is not a function"))).toBe(false);
    expect(isNetworkError(new ApiError(500, "boom", "boom"))).toBe(false);
    expect(isNetworkError("fetch failed")).toBe(false);
  });
});

describe("problemText", () => {
  it("says it needs a connection only when it does", () => {
    expect(problemText(expoOffline, t, "mobile.voice.failed")).toBe(en["mobile.needsConnection"]);
    expect(problemText(new Error("Unsupported FormDataPart implementation"), t, "mobile.voice.failed")).toBe(
      en["mobile.voice.failed"],
    );
  });

  it("gives the server's own reason", () => {
    expect(problemText(new ApiError(429, "Slow down", "Slow down"), t, "mobile.voice.failed")).toBe("Slow down");
  });
});

describe("authProblem", () => {
  it("says the phone is offline when expo/fetch couldn't reach the server", () => {
    expect(authProblem(expoOffline, "signIn")).toEqual({ form: "auth.offline" });
    expect(authProblem(new Error("something else"), "signIn")).toEqual({ form: "auth.somethingWrong" });
  });
});

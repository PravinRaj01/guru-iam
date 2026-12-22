import { describe, expect, it } from "vitest";
import { errorMessage, errorName } from "./errors";

describe("errorMessage", () => {
  it("uses an Error's message, or a thrown string", () => {
    expect(errorMessage(new Error("Network down"))).toBe("Network down");
    expect(errorMessage("Plain text")).toBe("Plain text");
  });

  it("falls back for anything without a message", () => {
    expect(errorMessage(new Error(""))).toBe("Something went wrong. Please try again.");
    expect(errorMessage({ code: 1 }, "Try later")).toBe("Try later");
    expect(errorMessage(undefined, "Try later")).toBe("Try later");
  });
});

describe("errorName", () => {
  it("gives the error's name, or an empty string", () => {
    // Browsers throw a DOMException here, which is an Error; jsdom's DOMException isn't, so a
    // named Error stands in for it.
    const aborted = Object.assign(new Error("stopped"), { name: "AbortError" });
    expect(errorName(aborted)).toBe("AbortError");
    expect(errorName("text")).toBe("");
  });
});

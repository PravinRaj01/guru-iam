import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RotatingStatus } from "./RotatingStatus";

describe("RotatingStatus", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("cycles the visible line but gives screen readers one steady label", () => {
    vi.useFakeTimers();
    render(<RotatingStatus label="Finding the right words for today…" lines={["Taking a breath…", "Almost there…"]} />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Taking a breath…");
    expect(screen.getByText("Taking a breath…")).toHaveAttribute("aria-hidden");
    expect(screen.getByText("Finding the right words for today…")).toHaveClass("sr-only");

    act(() => {
      vi.advanceTimersByTime(2200);
    });
    expect(status).toHaveTextContent("Almost there…");
    act(() => {
      vi.advanceTimersByTime(2200);
    });
    expect(status).toHaveTextContent("Taking a breath…");
  });
});

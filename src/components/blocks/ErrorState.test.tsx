import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { ErrorState } from "./ErrorState";

describe("ErrorState", () => {
  it("announces the error and retries on click", () => {
    const onRetry = vi.fn();
    renderWithApp(<ErrorState onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load this");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("can't be retried twice while a retry runs", () => {
    renderWithApp(<ErrorState onRetry={() => {}} retrying />);
    expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
  });

  it("speaks Malay and takes its own message", () => {
    renderWithApp(<ErrorState title="Journal is offline" onRetry={() => {}} />, { language: "ms" });
    expect(screen.getByRole("alert")).toHaveTextContent("Journal is offline");
    expect(screen.getByRole("button", { name: "Cuba lagi" })).toBeInTheDocument();
  });
});

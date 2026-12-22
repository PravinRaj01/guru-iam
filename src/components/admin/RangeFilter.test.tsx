import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RangeFilter } from "./RangeFilter";

describe("RangeFilter", () => {
  it("marks the chosen range and reports a new one", () => {
    const onChange = vi.fn();
    render(<RangeFilter value={30} onChange={onChange} />);
    expect(screen.getByRole("group", { name: "Date range" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "30 days" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "All time" }));
    expect(onChange).toHaveBeenCalledWith(null);
  });
});
